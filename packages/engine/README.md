# Quill Engine

Local grammar, style, and AI writing assistant HTTP server (`http://127.0.0.1:8730`) implementing [`docs/CONTRACT.md`](../../docs/CONTRACT.md).

## Prerequisites

- **Node.js 22+** (uses built-in `node:sqlite`)
- **pnpm 10+**
- **Java 17+** (OpenJDK 21 recommended; Homebrew and system Java installations are auto-detected)
- **curl**, **unzip**, and either **sha256sum** (Linux) or **shasum** (macOS) for the LanguageTool download

AI features additionally need an OpenAI-compatible local model proxy, normally
CLIProxyAPI at `http://127.0.0.1:8317`. Set `QUILL_PROXY_BASE_URL` and
`QUILL_PROXY_API_KEY`, or use the CLIProxyAPI config file. Without a proxy the
engine still starts and serves rules/LanguageTool checks, but `/health` correctly
reports `ai:false` and AI-only endpoints are unavailable.

## Setup

From the repository root, install dependencies, then download and verify
LanguageTool 6.6 into `packages/engine/vendor/` (idempotent, safe to re-run):

```bash
pnpm install
pnpm --filter engine run setup
```

`run` is required for the setup script because `pnpm setup` is pnpm's own
global-command installer.

Build TypeScript output:

```bash
pnpm --filter engine build
```

## Running

Start in foreground:

```bash
pnpm --filter engine start
```

Development mode (watch):

```bash
pnpm --filter engine dev
```

## Background Service (macOS launchd)

On macOS, install and start the `local.quill.engine` LaunchAgent so the engine starts automatically at login:

```bash
pnpm --filter engine install-launchd
```

Check health:

```bash
curl -s http://127.0.0.1:8730/health
```

View logs:

```bash
tail -f ~/Library/Logs/Quill/engine.log
```

Stop / unload the LaunchAgent:

```bash
launchctl bootout "gui/$(id -u)/local.quill.engine"
```

Restart the LaunchAgent:

```bash
launchctl kickstart -k "gui/$(id -u)/local.quill.engine"
```

## Tests & Evals

Run the Vitest suite:

```bash
pnpm --filter engine test
```

Run the 150+ text precision/recall/latency eval across `claude-haiku-5-5`, `claude-opus-5-5`, and `gemini-4-hydrogen-xhigh`:

```bash
pnpm --filter engine eval
```
