# Quill

Quill is a **free**, **private**, **open-source** writing assistant. It is an
offline, rule-based alternative to Grammarly Premium, built entirely from
deterministic local checks — offline spell checking, grammar and style rules,
and a Flesch readability score.

> Quill is local-only. There is no telemetry and no network access at runtime.
> Every check is rule-based and runs on your own device. An AI slot coming later
> will allow an optional provider; until then the UI shows "AI not connected".

## Why Quill

- **Free** — no subscription, no paywall, no account.
- **Private** — your writing never leaves your device.
- **Open-source** — MIT licensed; you can read and audit every line.
- **Local-only** — all checks run in the browser or the desktop app.
- **No telemetry** — we do not collect usage, analytics, or crash data.
- **No network** — no remote fonts, scripts, services, or model calls.
- **Rule-based** — spelling, grammar, style, and readability come from local
  rules and offline dictionaries, not from a model.
- **AI slot coming later** — a single provider seam exists for a future,
  optional AI feature; today AI features show "AI not connected".

## What it checks

- Spelling using Hunspell dictionaries bundled from `dictionary-en-gb` and
  `dictionary-en-us` (en-GB and en-US).
- Grammar and style rules (repeated words, passive voice, long sentences,
  weak words, punctuation and capitalisation, and common confused words).
- Readability: Flesch Reading Ease and Flesch–Kincaid grade level.

## Platforms

- Chrome / Brave (Manifest V3 extension).
- macOS menu-bar app (Tauri plus a Swift accessibility helper).

## Documentation

- [Installation](INSTALL.md) — how to build, install, and use Quill.
- [Privacy](PRIVACY.md) — what Quill does (and does not) do with your data.
- [Specification](SPEC.md) — the binding product specification.
- [Task board](TASKS.md) — the build plan and file ownership.

## Development

Quill is a pnpm workspace. Install dependencies and verify everything with:

```sh
pnpm install --offline
pnpm check
```

`pnpm check` runs the TypeScript typecheck, ESLint, and the Vitest suite.

## License

Quill is released under the [MIT License](../LICENSE).
