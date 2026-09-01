# @ooo-razum/pi-open-webui

**A [RAZUM](https://razum.group/) open-source package.**

Dynamic [Open WebUI](https://openwebui.com/) model provider for the Pi coding agent.
It adds **Open WebUI** to Pi's `/login` screen, securely stores the selected server and API token, and discovers every model available to that account.

## Install

```bash
pi install npm:@ooo-razum/pi-open-webui
```

You can also test a Git checkout without installing it permanently:

```bash
pi -e ./pi-open-webui
```

## Connect

In Pi, run:

```text
/login open-webui
```

Enter:

1. Your Open WebUI server URL, for example `https://webui.example.com`.
2. Your Open WebUI API token.

The extension validates the connection using Open WebUI's `/api/models` endpoint. After login, open `/model` and select a model under the `open-webui` provider.

The server URL and token are stored by Pi in `~/.pi/agent/auth.json`. The token is entered through Pi's masked secret prompt and is never part of this package.

## Environment variables

Headless environments can configure the provider without `/login`:

```bash
export OPEN_WEBUI_BASE_URL="https://webui.example.com"
export OPEN_WEBUI_API_KEY="sk-..."
pi
```

## Supported URL forms

All these values are normalized to the native Open WebUI API base URL:

- `https://webui.example.com`
- `https://webui.example.com/api`
- `https://webui.example.com/api/v1`
- `https://webui.example.com/openai/v1`

The extension uses `/api/models` for discovery and `/api/chat/completions` for model requests. This works even when Open WebUI's optional direct OpenAI passthrough is disabled.

Unencrypted HTTP is accepted for localhost. For other hosts, the login flow displays an explicit warning because a bearer token sent over HTTP can be intercepted.

## Dynamic model catalog

The provider:

- discovers models available to the authenticated Open WebUI user;
- removes duplicate model IDs;
- reads context/output limits and modality metadata when available;
- caches the last successful catalog through Pi's model store;
- refreshes the catalog after login and when Pi refreshes model providers.

## Remove credentials or package

```text
/logout open-webui
```

```bash
pi remove npm:@ooo-razum/pi-open-webui
```

## Development

```bash
npm install
npm test
npm run check
npm run pack:check
```

## Security

Pi extensions execute with the user's full system permissions. Review package source before installing. Never commit Open WebUI tokens to source control, package files, examples, or issue reports.

## About RAZUM

Built and maintained by [RAZUM](https://razum.group/).

**Author:** Semenchul Alexandr — [semenchuk@razum.life](mailto:semenchuk@razum.life)

## License

MIT © Semenchul Alexandr / RAZUM
