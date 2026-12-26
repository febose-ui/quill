# Quill

Quill is a **free**, **private**, **open-source** writing assistant. The
repository contains two browser-extension lanes:

- **Engine-backed**: `packages/extension` talks to the local engine in
  `packages/engine` for LanguageTool-backed checking, statistics, rewrites,
  citations/originality tools, and optional AI features through a configured
  local model proxy.
- **Offline-only**: `apps/extension` uses `packages/core` for deterministic,
  bundled spelling, grammar, style, and readability checks with no engine and
  no runtime network access.

Neither lane sends telemetry. In the engine-backed lane, rules and
LanguageTool run locally; optional AI behavior depends on the model proxy you
configure. The offline-only lane remains the **free**, **private**,
**open-source**, **local-only**, **no telemetry**, **no network**,
**rule-based** implementation described by the historical specification.

## What it checks

Depending on the lane and configuration, Quill can check:

- Spelling using bundled Hunspell dictionaries or local LanguageTool.
- Grammar and style rules, including repeated words, passive voice, long
  sentences, weak words, punctuation, capitalization, and confused words.
- Readability, including Flesch Reading Ease and Flesch–Kincaid grade level.
- Engine-backed writing statistics, goals, citations, originality, rewrites,
  and optional model-assisted checks.

## Platforms

- Chrome / Brave (Manifest V3 extension): engine-backed or offline-only.
- macOS menu-bar app (Tauri plus a Swift accessibility helper).

## Documentation

- [Dev-box setup](DEVBOX.md) — fresh-machine clone and run commands.
- [Installation](INSTALL.md) — platform installation details.
- [Privacy](PRIVACY.md) — what Quill does (and does not do) with your data.
- [Specification](SPEC.md) — the historical offline-product specification.
- [Task board](TASKS.md) — the build plan and file ownership.
- [Status: extension](STATUS-extension.md) — what works in the extensions and
  how it was checked, newest first.
- [Status: engine](STATUS-engine.md) — engine accuracy, speed and fixes.
- [Verification of the bug sweep](VERIFY-BUGFIXES.md) — each finding and its
  repro.
- [Final report](FINAL_REPORT.md) — the close-out report for the build.
- [Engine evals](engine/EVALS.md) and [tuning guide](../packages/engine/evals/tuning/README.md) — how accuracy is measured.
- [Third-party notices](THIRD_PARTY.md) — bundled components and licences.
- [Engine README](../packages/engine/README.md) — local engine setup and
  service management.

## Development

Install dependencies and run the root workspace gate with:

```sh
pnpm install
pnpm check
```

Then use the lane-specific commands in [DEVBOX.md](DEVBOX.md). A fresh machine
needs the network-enabled `pnpm install`; `--offline` is only for machines
whose pnpm store is already populated.

## License

Quill is released under the [MIT License](../LICENSE).
