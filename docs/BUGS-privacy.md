# R8 — Privacy / folder-rules review

Reviewer: read-only privacy/folder-rules sub-agent.
Target: base branch `quill-v2`, HEAD `7be5957f16a9856ca04beda9407473a545efd8d2`.
Worktree: isolated worktree of `/Users/ops/quill`.

## Scope & method

Audited all shipped source under `packages/core`, `apps/extension`, `apps/mac`, `apps/site`, plus `docs`, for: network calls (`fetch`/XHR/WebSocket/axios/EventSource/sendBeacon), telemetry, AI/SDK imports outside `packages/core/ai`, secrets/API keys, remote assets in HTML/CSS, broad host permissions, out-of-repo reads/writes, and violations of the folder rules. Legacy `packages/engine` and `packages/extension` were treated as out of scope but checked for leakage into the v2 build.

Method: exhaustive static analysis (targeted greps + reading all relevant shipped source, configs, manifests, build scripts, Swift/Rust/shell helpers, HTML/CSS). **Tests were not executed:** `node_modules` is absent in this worktree, and a fresh install would have to read the external pnpm store outside the repo (`/Users/ops/Library/pnpm/store/v11`), which the hard rules forbid. Findings below are therefore from source inspection, not a test run.

---

## Findings

### 1. MINOR — Offline compliance guardrail has uncovered file-type and evasion gaps

- **Exact location:** `packages/core/audit/compliance.test.ts:31`, `packages/core/audit/compliance.test.ts:47-53`, `packages/core/audit/compliance.test.ts:72-79`.
- **What breaks:** The guardrail that enforces the "no network / no AI SDK" hard constraints only scans files matching `/\.tsx?$/` (`isShippedSource`, lines 47-53) across the four `SCAN_ROOTS` (line 31). It explicitly skips every other shipped file type: `.mjs` build scripts, `.html`, `.css`, `.json`, Swift (`apps/mac/selection/main.swift`), Rust (`apps/mac/shell/src-tauri/src/*.rs`) and shell scripts (`apps/mac/selection/build.sh`). Its network detection (lines 72-79) is a fixed set of regexes for `fetch(`, `XMLHttpRequest`, `WebSocket`, `axios`, `new EventSource`, `navigator.sendBeacon`; it would not catch indirect access such as `globalThis['fetch'](...)` or `[ 'fetch' ]`-style computed access. The site's asset check (`apps/site/a11y.test.ts:46-61`) inspects only the three HTML page strings for remote `src`/`href`/`@import`/`url(...)`; it does **not** scan `apps/site/styles.css` or the extension/mac CSS files at all.

  This is a latent coverage gap, not a current violation: independent greps of all those file types found no remote assets or network calls today. But the enforcement mechanism the project relies on for its central privacy claim can be bypassed by a future change in exactly those unscanned files, and the site CSS is entirely unprotected.
- **How to reproduce:** Add a line such as `background-image: url(https://tracker.example/pixel.png);` to `apps/site/styles.css`, or a computed `globalThis['fetch']('https://example.com')` to a shipped `.ts` file, then run the guardrail. `pnpm exec vitest run packages/core/audit/compliance.test.ts apps/site/a11y.test.ts` still passes because neither test examines those inputs.
- **Proposed fix:** Extend `isShippedSource`/`SCAN_ROOTS` coverage (or add a companion guardrail) to include `.mjs`, `.html`, `.css`, `.swift`, `.rs` and `.sh` under the four roots. For HTML/CSS add a regex check for remote `https?://`/`//`-protocol `src`, `href`, `@import` and `url(...)`. For the dynamic-call gap, add patterns for bracket/computed access (`\[\s*['"](fetch|XMLHttpRequest|WebSocket|sendBeacon|axios|EventSource)['"]\s*\]`) and note that a linter rule (e.g. a `no-restricted-properties` entry for `fetch`/`XMLHttpRequest`) is a stronger long-term enforcement than regexes. At minimum, make `apps/site/a11y.test.ts` read and scan `styles.css` alongside the HTML pages.

### 2. MINOR — Site "View source docs" link escapes the site's owned folder / web root

- **Exact location:** `apps/site/index.html:39`.
- **What breaks:** `<a class="button" href="../../docs/README.md">View source docs</a>` resolves, from `apps/site/`, to the repository's `docs/` folder. When `apps/site` is published as a standalone static site (its intended deployment), that relative path climbs above the web root and the link is broken. It is also a reference from an agent-owned area (`apps/site/**`, owned by `site-docs` per `docs/SPEC.md:49-67`) to a folder the site does not own. This is the same defect previously recorded as F5 in `docs/REVIEW.md:126-132` and is still present at this HEAD.
- **How to reproduce:** Serve `apps/site` as the document root (e.g. open `apps/site/index.html` with `docs/` not present as a sibling parent) and follow the "View source docs" link — it 404s / escapes the root. No automated test catches it: `apps/site/a11y.test.ts` only rejects remote URLs, not `../` escapes.
- **Proposed fix:** Point the link at a local page within the site (e.g. add a `source.html`/`docs.html` page under `apps/site/` and link to it), or replace it with a full, intentional URL to the public repository. If the link must reach the checkout's `docs/`, document that `apps/site` is only ever served from the repo root and add an assertion in `apps/site/a11y.test.ts` that internal links stay within the site root.

---

## Verified correct

No blocker- or major-severity privacy/folder violations were found. The following were explicitly checked and found clean:

- **No network calls in shipped source.** Greps for `fetch(`, `XMLHttpRequest`, `WebSocket`, `axios`, `EventSource`, `sendBeacon`, `http(s)://` and `wss://` over all shipped `.ts`/`.tsx` source matched only compliance/test files, comments, or benign `Map.get` calls. Build scripts (`apps/extension/scripts/build.mjs`, `apps/mac/webview/build.mjs`) use only `esbuild` and `node:fs`; the offline Hunspell dictionaries are inlined at build time via `?raw` (`packages/core/spell/index.ts:3-6`), with no runtime loader.
- **No AI models/SDKs outside the single seam.** `packages/core/ai/Provider.ts:1-14` contains only the `Provider` interface and `NullProvider` returning `"AI not connected"`; `packages/core/ai/index.ts` is a pure barrel. No Ollama/LanguageTool/OpenAI/Anthropic/LangChain/Generative-AI/Transformers references, no `implements Provider` or second `Provider` definition anywhere in shipped source.
- **No telemetry.** `packages/core/analytics/**` is local string processing plus an in-memory word log; persistence is delegated to `chrome.storage.local` (`apps/extension/background/index.ts`) / local app storage. No analytics SDK, crash reporter, event beacon or device fingerprinting.
- **No secrets or API keys.** No key/token/password assignments, private-key material, or external `.env` references in shipped source or docs. (The legacy `packages/engine` and `docs/CONTRACT.md`/engine docs describe reading a key from `/opt/homebrew/etc/cliproxyapi.conf` — legacy/out of scope and not referenced by v2 code.)
- **No remote assets in HTML/CSS.** All `src`/`href` in extension, mac-webview and site HTML are local relative paths; `styles.css`, `popup/style.css`, `sidepanel/style.css` and `webview.css` contain no `url(...)`/`@import`/remote font references.
- **Manifest is privacy-clean.** `apps/extension/manifest.json:7` has `"host_permissions": []`; `:6` permissions are limited to `storage`, `activeTab`, `scripting`, `sidePanel`; `:28-29` CSP is `script-src 'self'; object-src 'self'` with no remote sources or `unsafe-eval`; no `http(s)://` anywhere in the manifest. `content_scripts[0].matches = ["<all_urls>"]` is a DOM-injection match pattern, not a network host permission, and is required for the "works everywhere you write" feature. Chrome API usage (`runtime`, `storage.local`, `tabs.query/sendMessage`) stays within declared permissions.
- **Legacy packages do not leak into the v2 build.** `pnpm-workspace.yaml` includes only `packages/core` and `apps/*`; `tsconfig.json` (lines 14-20), `eslint.config.js` (lines 8-17), `vitest.config.ts` (line 26) and `packages/core/audit/compliance.test.ts` (lines 29-31) all exclude `packages/engine` and `packages/extension`. No v2 shipped module imports from them.
- **No out-of-repo reads/writes.** Filesystem access in source is repo-relative: the guardrail resolves the root from `import.meta.url`, and both build scripts resolve `outDir` from their own script URL and write only to their owned `dist/` folders. The Swift helper reads the system selection via the Accessibility API (its intended function) and communicates over stdin/stdout only; the Rust command (`apps/mac/shell/src-tauri/src/commands.rs`) spawns that helper at a path relative to `CARGO_MANIFEST_DIR`, inside the repo. No networking crates in `Cargo.toml`; Tauri configs contain no remote URLs. (Cargo.lock `registry+https://...crates.io-index` entries are build-time crate sources, not runtime calls.)
- **Folder rules / AI seam ownership respected.** All AI-related code is confined to `packages/core/ai`; no shipped area writes outside its owned folder.

---

## Total count

**2 findings** — 0 blocker, 0 major, 2 minor (both defense-in-depth / low-impact: guardrail coverage gap and a broken site link). No current runtime network, telemetry, AI, or secret exposure was found in shipped v2 source.
