# Third-party notices

Quill is built from open-source components. This file lists the third-party
software used by Quill and the licences under which it is made available. It is
an attribution summary only — the full licence texts accompany the upstream
packages and toolchains, and no licence text is reproduced here. Quill itself is
released under the [MIT License](../LICENSE).

Versions below are the ones pinned in `pnpm-lock.yaml` (and `Cargo.toml` for
Tauri) at the time of writing.

## Bundled / runtime components

These are incorporated into the shipped extension and macOS app.

| Component | Version | Licence | Role | Source |
| --- | --- | --- | --- | --- |
| `nspell` | 2.1.5 | MIT | Hunspell-based spell-check engine; provides `correct()` / `suggest()`. | <https://github.com/wooorm/nspell> |
| `dictionary-en-gb` | 2.4.0 | MIT AND BSD | Bundled British-English Hunspell `.aff` / `.dic` data. | <https://github.com/wooorm/dictionaries> |
| `dictionary-en-us` | 2.2.1 | MIT AND BSD | Bundled American-English Hunspell `.aff` / `.dic` data. | <https://github.com/wooorm/dictionaries> |
| `preact` | 10.29.8 | MIT | UI component library for the extension popup and macOS results panel. | <https://github.com/preactjs/preact> |

For `dictionary-en-gb` and `dictionary-en-us`, the dictionary and affix files
are licensed `(MIT AND BSD)`; the packaging code is MIT © Titus Wormer. The
word lists originate from `wordlist.aspell.net`.

## Build and development tooling

These run only at build/test time and are not shipped to end users.

| Component | Version | Licence | Role | Source |
| --- | --- | --- | --- | --- |
| `esbuild` | 0.21.5 | MIT | Bundles TypeScript into browser JavaScript for the extension. | <https://github.com/evanw/esbuild> |
| TypeScript | 5.9.3 | Apache-2.0 | Static type checking and compilation (`tsc`). | <https://github.com/microsoft/TypeScript> |
| Vitest | 2.1.9 | MIT | Unit-test runner. | <https://github.com/vitest-dev/vitest> |
| ESLint | 9.39.5 | MIT | Static analysis / linting. | <https://github.com/eslint/eslint> |
| Prettier | 3.10.1 | MIT | Source formatting. | <https://github.com/prettier/prettier> |

TypeScript is Apache-2.0 (Microsoft). The other tools in this section are MIT.

## Platform toolchains (macOS app)

| Component | Version | Licence | Role | Source |
| --- | --- | --- | --- | --- |
| Tauri | 1 (`tauri = "1"`) | MIT OR Apache-2.0 | Menu-bar app shell, system tray and global shortcut. | <https://github.com/tauri-apps/tauri> |
| Swift toolchain (`swiftc`, Xcode command-line tools) | system-provided | Apache-2.0 with the Swift runtime library exception | Builds the macOS accessibility helper (`apps/mac/selection`). | <https://swift.org/LICENSE> |

## Offline, privacy and AI guarantees

- **Dictionaries are bundled locally.** The Hunspell `.aff` / `.dic` data is
  packaged with the app; nothing is downloaded on demand.
- **No network at runtime.** Quill makes no network calls — no `fetch`,
  `XMLHttpRequest`, WebSockets, remote fonts or scripts, and no telemetry.
- **No AI or model runtime is included.** Quill has no LLM, Ollama,
  LanguageTool or other model/SDK dependency. The sole AI seam is
  `packages/core/ai/Provider.ts`, which ships only `NullProvider` returning
  "AI not connected"; no model code is imported or implemented anywhere else.
