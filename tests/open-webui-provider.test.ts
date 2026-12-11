import assert from "node:assert/strict";
import test from "node:test";
import {
  mapOpenWebUIModels,
  normalizeOpenWebUIUrl,
  PROVIDER_ID,
} from "../extensions/open-webui-provider.ts";

test("normalizes Open WebUI root and known API URLs", () => {
  assert.equal(normalizeOpenWebUIUrl("https://webui.example.com"), "https://webui.example.com/api");
  assert.equal(normalizeOpenWebUIUrl("https://webui.example.com/"), "https://webui.example.com/api");
  assert.equal(normalizeOpenWebUIUrl("https://webui.example.com/api"), "https://webui.example.com/api");
  assert.equal(normalizeOpenWebUIUrl("https://webui.example.com/api/v1"), "https://webui.example.com/api");
  assert.equal(normalizeOpenWebUIUrl("https://webui.example.com/openai/v1"), "https://webui.example.com/api");
  assert.equal(
    normalizeOpenWebUIUrl("https://example.com/team/openai/v1"),
    "https://example.com/team/api",
  );
});

test("rejects invalid and credential-bearing URLs", () => {
  assert.throws(() => normalizeOpenWebUIUrl("webui.example.com"), /valid absolute/);
  assert.throws(() => normalizeOpenWebUIUrl("ftp://webui.example.com"), /https:\/\/ or http:\/\//);
  assert.throws(() => normalizeOpenWebUIUrl("https://user:pass@webui.example.com"), /credentials/);
});

test("maps and deduplicates Open WebUI models", () => {
  const models = mapOpenWebUIModels(
    {
      data: [
        {
          id: "openrouter.google/gemini-3-flash-preview",
          name: "Gemini Flash",
          context_length: 1_048_576,
          top_provider: { max_completion_tokens: 65_536 },
          architecture: { input_modalities: ["text", "image"] },
        },
        { id: "local/qwen", name: "Local Qwen" },
        { id: "local/qwen", name: "Duplicate" },
        { id: "" },
        {},
      ],
    },
    "https://webui.example.com/api",
  );

  assert.equal(models.length, 2);
  assert.deepEqual(
    models.map((model) => model.id),
    ["openrouter.google/gemini-3-flash-preview", "local/qwen"],
  );

  const gemini = models[0];
  assert.equal(gemini.provider, PROVIDER_ID);
  assert.equal(gemini.contextWindow, 1_048_576);
  assert.equal(gemini.maxTokens, 65_536);
  assert.equal(gemini.reasoning, true);
  assert.deepEqual(gemini.input, ["text", "image"]);

  const local = models[1];
  assert.equal(local.contextWindow, 128_000);
  assert.equal(local.maxTokens, 16_384);
  assert.deepEqual(local.input, ["text"]);
});

test("maps Qwen3 thinking to the reasoning_effort levels its servers accept", () => {
  const [exp, plain] = mapOpenWebUIModels(
    { data: [{ id: "qwen3.8-exp" }, { id: "llama-3.1-8b" }] },
    "https://webui.example.com/api",
  );

  assert.equal(exp.reasoning, true);
  assert.equal(exp.compat?.supportsReasoningEffort, true);
  assert.deepEqual(exp.thinkingLevelMap, {
    off: "none",
    minimal: null,
    low: "low",
    medium: "medium",
    high: "xhigh",
    xhigh: "xhigh",
    max: null,
  });

  assert.equal(plain.reasoning, false);
  assert.equal(plain.compat?.supportsReasoningEffort, false);
  assert.equal(plain.thinkingLevelMap, undefined);
});
