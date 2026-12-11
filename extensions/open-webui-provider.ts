import {
  createProvider,
  type ApiKeyCredential,
  type Model,
  type ProviderAuthInteraction,
  type RefreshModelsContext,
} from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/compat";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const PROVIDER_ID = "open-webui";
export const PROVIDER_NAME = "Open WebUI";
export const BASE_URL_ENV = "OPEN_WEBUI_BASE_URL";
export const API_KEY_ENV = "OPEN_WEBUI_API_KEY";

const DEFAULT_CONTEXT_WINDOW = 128_000;
const DEFAULT_MAX_TOKENS = 16_384;
const REQUEST_TIMEOUT_MS = 15_000;

type OpenWebUIModel = {
  id?: unknown;
  name?: unknown;
  context_length?: unknown;
  max_output_tokens?: unknown;
  architecture?: {
    modality?: unknown;
    input_modalities?: unknown;
  };
  top_provider?: { max_completion_tokens?: unknown };
  info?: { meta?: Record<string, unknown> };
};

type OpenWebUIModelsResponse = { data?: OpenWebUIModel[] };

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

function isLoopback(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

export function normalizeOpenWebUIUrl(input: string): string {
  const raw = input.trim();
  if (!raw) throw new Error("Open WebUI URL is required");

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a valid absolute Open WebUI URL, for example https://webui.example.com");
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Open WebUI URL must use https:// or http://");
  }
  if (url.username || url.password) throw new Error("Do not include credentials in the Open WebUI URL");

  url.search = "";
  url.hash = "";
  let path = url.pathname.replace(/\/+$/, "");

  if (/\/openai\/v1$/i.test(path)) {
    path = path.replace(/\/openai\/v1$/i, "/api");
  } else if (/\/api\/v1$/i.test(path)) {
    path = path.replace(/\/api\/v1$/i, "/api");
  } else if (!/\/api$/i.test(path)) {
    path = `${path}/api`;
  }

  url.pathname = path.replace(/\/{2,}/g, "/");
  return url.toString().replace(/\/$/, "");
}

function supportsImages(model: OpenWebUIModel, id: string): boolean {
  const modalities = model.architecture?.input_modalities;
  if (Array.isArray(modalities) && modalities.includes("image")) return true;
  if (typeof model.architecture?.modality === "string" && model.architecture.modality.includes("image")) {
    return true;
  }
  return /(vision|[-/]vl(?:[-/]|$)|gemini|gpt-(?:4o|5-image)|claude|grok-4|image)/i.test(id);
}

function supportsReasoning(id: string): boolean {
  return /(reasoning|deep-research|deepseek-r1|qwen3|(?:^|[./])o[134](?:-|$)|gpt-5|claude-(?:sonnet|opus)-4|glm-5|gemini-(?:2\.5-pro|3)|grok-4)/i.test(id);
}

// DashScope and vLLM serve the Qwen3 family with reasoning_effort, and reject
// any value outside none|low|medium|xhigh ("minimal" and "high" are 400s).
// Map Pi's levels onto that accepted set so the request never fails.
const QWEN3_THINKING_LEVEL_MAP = {
  off: "none",
  minimal: null,
  low: "low",
  medium: "medium",
  high: "xhigh",
  xhigh: "xhigh",
  max: null,
} as const;

function isQwen3Reasoning(id: string): boolean {
  return /(^|[./])qwen3/i.test(id);
}

export function mapOpenWebUIModels(
  payload: OpenWebUIModelsResponse,
  baseUrl: string,
): Model<"openai-completions">[] {
  const unique = new Map<string, OpenWebUIModel>();
  for (const model of payload.data ?? []) {
    if (typeof model.id === "string" && model.id.length > 0 && !unique.has(model.id)) {
      unique.set(model.id, model);
    }
  }

  return [...unique.values()].map((model) => {
    const id = model.id as string;
    const metadata = model.info?.meta;
    const reasoning = supportsReasoning(id);
    const qwen3 = reasoning && isQwen3Reasoning(id);
    return {
      id,
      name: typeof model.name === "string" && model.name.length > 0 ? model.name : id,
      api: "openai-completions",
      provider: PROVIDER_ID,
      baseUrl,
      reasoning,
      input: supportsImages(model, id) ? ["text", "image"] : ["text"],
      contextWindow: positiveInteger(model.context_length ?? metadata?.context_length, DEFAULT_CONTEXT_WINDOW),
      maxTokens: positiveInteger(
        model.max_output_tokens ?? model.top_provider?.max_completion_tokens ?? metadata?.max_output_tokens,
        DEFAULT_MAX_TOKENS,
      ),
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      ...(qwen3 ? { thinkingLevelMap: QWEN3_THINKING_LEVEL_MAP } : {}),
      compat: {
        supportsDeveloperRole: false,
        supportsReasoningEffort: qwen3,
        maxTokensField: "max_tokens",
      },
    };
  });
}

async function readError(response: Response): Promise<string> {
  const text = await response.text();
  return text.replace(/\s+/g, " ").trim().slice(0, 300);
}

function requestSignal(parent?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

export async function fetchOpenWebUIModels(
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<Model<"openai-completions">[]> {
  const response = await fetch(`${baseUrl}/models`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
    signal: requestSignal(signal),
  });

  if (!response.ok) {
    const detail = await readError(response);
    throw new Error(
      `Open WebUI model request failed: ${response.status} ${response.statusText}${detail ? ` — ${detail}` : ""}`,
    );
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    throw new Error(`Open WebUI returned ${contentType || "an unknown content type"} instead of JSON`);
  }

  const models = mapOpenWebUIModels((await response.json()) as OpenWebUIModelsResponse, baseUrl);
  if (models.length === 0) throw new Error("Open WebUI returned no models for this account");
  return models;
}

async function login(interaction: ProviderAuthInteraction): Promise<ApiKeyCredential> {
  const enteredUrl = await interaction.prompt({
    type: "text",
    message: "Open WebUI URL",
    placeholder: "https://webui.example.com",
  });
  const baseUrl = normalizeOpenWebUIUrl(enteredUrl);
  const parsed = new URL(baseUrl);

  if (parsed.protocol === "http:" && !isLoopback(parsed.hostname)) {
    const choice = await interaction.prompt({
      type: "select",
      message: "This URL uses unencrypted HTTP. The API token can be intercepted. Continue?",
      options: [
        { id: "cancel", label: "Cancel", description: "Use HTTPS instead" },
        { id: "continue", label: "Continue", description: "I understand the risk" },
      ],
    });
    if (choice !== "continue") throw new Error("Login cancelled");
  }

  const apiKey = (
    await interaction.prompt({
      type: "secret",
      message: "Open WebUI API token",
      placeholder: "sk-...",
    })
  ).trim();
  if (!apiKey) throw new Error("Open WebUI API token is required");

  interaction.notify({ type: "progress", message: "Checking Open WebUI and loading models..." });
  const models = await fetchOpenWebUIModels(baseUrl, apiKey, interaction.signal);
  interaction.notify({ type: "info", message: `Connected to Open WebUI. Found ${models.length} models.` });

  return {
    type: "api_key",
    key: apiKey,
    env: { [BASE_URL_ENV]: baseUrl },
  };
}

async function resolveAuth(input: {
  ctx: { env(name: string): Promise<string | undefined> };
  credential?: ApiKeyCredential;
}): Promise<
  | {
      auth: { apiKey: string; baseUrl: string };
      env: Record<string, string>;
      source: string;
    }
  | undefined
> {
  const apiKey = input.credential?.key ?? (await input.ctx.env(API_KEY_ENV));
  const configuredUrl = input.credential?.env?.[BASE_URL_ENV] ?? (await input.ctx.env(BASE_URL_ENV));
  if (!apiKey || !configuredUrl) return undefined;

  const baseUrl = normalizeOpenWebUIUrl(configuredUrl);
  return {
    auth: { apiKey, baseUrl },
    env: { [BASE_URL_ENV]: baseUrl },
    source: input.credential ? "stored Open WebUI connection" : `${API_KEY_ENV} and ${BASE_URL_ENV}`,
  };
}

async function fetchModels(context: RefreshModelsContext): Promise<readonly Model<"openai-completions">[]> {
  if (context.credential?.type !== "api_key" || !context.credential.key) return [];
  const configuredUrl = context.credential.env?.[BASE_URL_ENV];
  if (!configuredUrl) return [];
  return fetchOpenWebUIModels(normalizeOpenWebUIUrl(configuredUrl), context.credential.key, context.signal);
}

export function createOpenWebUIProvider() {
  return createProvider({
    id: PROVIDER_ID,
    name: PROVIDER_NAME,
    models: [],
    auth: {
      apiKey: {
        name: "Open WebUI server and API token",
        login,
        resolve: resolveAuth,
      },
    },
    fetchModels,
    api: openAICompletionsApi(),
  });
}

export default function openWebUIExtension(pi: ExtensionAPI): void {
  pi.registerProvider(createOpenWebUIProvider());

  pi.on("session_start", async (_event, ctx) => {
    const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const result = await ctx.modelRegistry.refresh({ providers: [PROVIDER_ID], signal });
    const error = result.errors.get(PROVIDER_ID);
    if (error && ctx.hasUI) {
      ctx.ui.notify(`Open WebUI model refresh failed: ${error.message}`, "warning");
    }
  });
}
