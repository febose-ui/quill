# Quill

Quill is a **free**, **private**, **open-source** writing assistant — an offline,
rule-based alternative to Grammarly Premium. Every check runs on your own device:
offline spell checking, grammar and style rules, and a Flesch readability score.
There is no telemetry and no network access at runtime.

> Quill is local-only. Your writing never leaves your device. All checking is
> deterministic, local TypeScript — not a model. An AI provider seam exists for a
> future optional feature; until a model is added, the UI shows
> **"AI not connected"**.

## Why Quill

- **Free** — no subscription, no paywall, no account.
- **Private** — your text is processed only on your device.
- **Open-source** — MIT licensed; you can read and audit every line.
- **Local-only and offline** — all checks run locally, with no network calls.
- **No telemetry** — no usage, analytics, or crash data is collected.
- **No network** — no remote fonts, scripts, services, or model calls. The
  extension declares no host permissions.
- **Rule-based** — spelling, grammar, style, and readability come from local
  rules and bundled offline dictionaries, not from an AI model.

## What it checks

- **Spelling** using Hunspell dictionaries bundled from `dictionary-en-gb` and
  `dictionary-en-us` (en-GB and en-US).
- **Grammar and style** — repeated words, passive voice, long sentences, weak
  words, punctuation and capitalisation, and common confused words.
- **Readability** — Flesch Reading Ease and Flesch–Kincaid grade level.

## Platforms

- **Chrome / Brave** — a Manifest V3 (MV3) browser extension.
- **macOS** — a menu-bar app built with Tauri plus a Swift accessibility helper
  (global shortcut **Cmd+Shift+.**).

## Documentation

- [Overview](docs/README.md) — what Quill is and what it checks.
- [Installation](docs/INSTALL.md) — how to build, install, and use Quill.
- [Privacy](docs/PRIVACY.md) — what Quill does (and does not) do with your data.
- [Specification](docs/SPEC.md) — the binding product specification.
- [Task board](docs/TASKS.md) — the build plan and file ownership.

## AI seam (not connected)

The only AI integration point is [`packages/core/ai/Provider.ts`](packages/core/ai/Provider.ts).
It defines a small `Provider` interface (`rewrite` and `tone`) and ships only a
`NullProvider`, which returns the literal string **"AI not connected"**. No model,
SDK, or API call exists anywhere in the codebase; UI surfaces show
"AI not connected" until a provider is added by a future release.

## Development

Quill is a pnpm workspace. Install dependencies and verify everything with:

```sh
pnpm install --offline
pnpm check
```

`pnpm check` runs the TypeScript typecheck, ESLint, and the Vitest suite.

## Polish

See [docs/POLISH.md](docs/POLISH.md) for the accessibility, performance, and
privacy checklist.

## License

Quill is released under the [MIT License](LICENSE).
