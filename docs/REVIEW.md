# Quill v2 — Independent spec-compliance review (Q10)

## Scope and method

| Item | Detail |
| --- | --- |
| Task | Q10 — read-only independent review against `docs/SPEC.md` |
| Reviewed snapshot | Worktree `t3/7de0cce8`, HEAD `ec6fc40` (`docs: queue runtime wiring fix Q14`) |
| Base branch named in the brief | `quill-v2` |
| Sources reviewed | All merged source in this worktree under `packages/core/**`, `apps/extension/**`, `apps/mac/**`, `apps/site/**`, plus the lead-owned contracts `packages/core/src/types.ts`, `packages/core/src/index.ts`, `apps/extension/shared/messages.ts`, `apps/extension/manifest.json`, `pnpm-workspace.yaml`, `package.json`, `packages/core/package.json`. |
| `pnpm check` | **PASS** after `pnpm install --offline`: typecheck, ESLint, and 26 test files / 199 tests green. No source was modified. |
| Independent checks | Targeted greps for network APIs, AI/SDK terms, `Provider` definitions, `any`, `console.*`, home-directory/secret references, and global-install/sudo commands over shipped source (excluding `*.test.*`, `node_modules`, `dist`). |

**Important snapshot caveat.** The local `quill-v2` branch has advanced past this worktree's
HEAD. Six SPEC §5 areas that exist at the current `quill-v2` tip are **absent from the
snapshot reviewed here**: `packages/core/spell`, `packages/core/grammar/rules`,
`packages/core/readability`, `apps/extension/gdocs`, `apps/mac/ui`, and `docs/DECISIONS.md`.
Merge commits for them exist on `quill-v2` (`0c7f29c`, `db56457`, `d16ab1d`, `853f94c`,
`7731e36`) but their code was not in this worktree and therefore was **not reviewed**. Per the
task instruction these areas are marked **PENDING**, not failed. The same tip also contains later
fixes/audits (`e5ef419` Q7, `c933799` Q8, `3e2ec40` Q11, `1752d5f` Q12, `1b494cf` Q13) that are
likewise outside this snapshot; where relevant this is called out in a finding.

---

## 1. Verdict per SPEC §2 hard constraint

| # | Constraint | Verdict | Evidence (file:line) |
| --- | --- | --- | --- |
| 1 | Local only — no telemetry/network, empty host permissions, no remote fonts/scripts | **PASS** | `apps/extension/manifest.json:7` `"host_permissions": []`; `:6` permissions limited to `storage`, `activeTab`, `scripting`; `:26-28` CSP `script-src 'self'; object-src 'self'`. Background uses only `chrome.runtime` (`apps/extension/background/index.ts:383-397`); content/UI use `chrome.runtime.sendMessage` (`apps/extension/content/index.ts:52-54`, `apps/extension/popup/messages.ts:17-22`). Independent grep found **no** `fetch(`, `XMLHttpRequest`, `WebSocket`, `axios`, `EventSource` or `sendBeacon` in shipped TS/TSX/HTML/CSS/Swift/Rust/mjs. Site pages use only local assets (`apps/site/*.html:11` `styles.css`), corroborated by the passing `apps/site/a11y.test.ts` (18 tests). Note: `content_scripts[0].matches = ["<all_urls>"]` (`manifest.json:19`) is a DOM-injection match pattern, not a network host permission. |
| 2 | No AI models / SDKs / runtimes | **PASS** (in-scope shipped source) | No Ollama / LanguageTool / OpenAI / Anthropic / LangChain / Generative-AI / Transformers / LLM references in shipped source (grep). `packages/core/ai/Provider.ts:1-14` is a pure interface + placeholder. `apps/extension/background/checker.ts:1-27` is a deterministic zero-issue stub. Enforcement: `packages/core/audit/compliance.test.ts:86-99,138-149`. **Caveat (F8):** legacy `packages/engine/**` and `packages/extension/**` still contain the old AI/LanguageTool/HTTP-server code, but they are outside the pnpm workspace (`pnpm-workspace.yaml:1-3`) and explicitly excluded from the shipped-source scan (`compliance.test.ts:29-36`). |
| 3 | One AI seam only; `Provider.ts` ships only `NullProvider`; UI shows "AI not connected" | **PASS** | Only definition is `packages/core/ai/Provider.ts:1` (`export interface Provider`) and `:6` (`export class NullProvider implements Provider`), both methods returning the literal at `:8,12`; grep found no other `Provider`/`NullProvider` definition or `implements Provider`. Literal shown in cards (`apps/extension/cards/renderSuggestionCard.ts:9,142`), popup UI (`apps/extension/popup/ui.ts:94-98`) and HTML (`popup/popup.html:11`, `options.html:11`), background `AI_STATUS` (`apps/extension/background/index.ts:346-348`) and contract (`shared/messages.ts:36`), and site copy. Guardrail: `compliance.test.ts:151-177`. |
| 4 | No servers; background worker uses only `chrome.runtime` messaging | **PASS** | `apps/extension/background/index.ts:1-16,374-397` registers a single `runtime.onMessage` listener and replies with `sendResponse`; no HTTP listener/socket. Tauri IPC is in-process (`apps/mac/shell/bridge/shortcut.ts:33-41`) and the Rust command spawns the local helper over stdio (`apps/mac/shell/src-tauri/src/commands.rs:36-69`). No network crates in `Cargo.toml`. Legacy `packages/engine/src/server.ts` is out of workspace (see F8). |
| 5 | Work only inside this repo; never touch home-dir secrets | **PASS** (no contrary evidence) | Process constraint, not mechanically provable from source. The only filesystem access in shipped/test code is repo-relative: `compliance.test.ts:13-27` resolves the repo root from `import.meta.url`; `apps/extension/scripts/build.mjs:23-25` from the script URL. Grep found no reference to `~/.ssh`, `~/.config`, `~/.hermes`, `.cli-proxy-api`, keychains or browser data. |
| 6 | No secrets / API keys | **PASS** | No `api_key`, secret/token/password assignment, or private-key material in shipped source (grep); no external `.env` is referenced. MIT `LICENSE` present at repo root. |
| 7 | No global installs, no sudo; pnpm only | **PASS** | Docs use `pnpm install --offline` + `pnpm check` (`docs/INSTALL.md:16-17`, `docs/README.md:50-51`, `docs/POLISH.md:78`). `apps/extension/scripts/build.mjs:4-5,17` uses the repo's esbuild devDependency. Only occurrence of "sudo" in the repo is the prose of `docs/SPEC.md:31`. |
| 8 | Disjoint file ownership | **PASS** (with caveat) | Process constraint. `docs/SPEC.md:36-70` defines ownership; merged commits in the history are scoped to single areas (e.g. `5e7ed2e` engine, `d373f0e` content, `1bed06f` popup, `995f12b` selection). A read-only review cannot independently prove authoring discipline for every commit. |

**§2 summary: 8/8 PASS for the shipped v2 source in this snapshot.** One informational caveat
(legacy AI/server packages) is recorded as F8.

---

## 2. SPEC §5 cross-package contracts — public API inventory

Status legend: **PRESENT** (exists in this worktree), **PENDING** (area absent from this snapshot; agent still running / merge not in this worktree), **PARTIAL** (API exists but a wiring defect blocks its effect).

| Subsystem (expected import path) | Required public API | Status | Evidence / note |
| --- | --- | --- | --- |
| spell (`@quill/core/spell`) | `createSpellChecker(locale?): SpellingChecker` with `checkWord`, `suggest`, `check`, `dispose` | **PENDING** | Directory absent. Export slot declared in `packages/core/package.json:10`. Merge `0c7f29c` exists on `quill-v2` tip only. |
| grammar engine (`@quill/core/grammar/engine`) | `runRules`, `createEngine(...).check`, `sortIssues`, `dedupeIssues` | **PRESENT** | `packages/core/grammar/engine/index.ts:4-5`; `engine.ts:30` (`runRules`), `:44` (`createEngine`), `:47-49` (`.check`); `issues.ts:67` (`sortIssues`), `:76` (`dedupeIssues`). Also exports `resolveOverlaps` (`issues.ts:94`). |
| rules (`@quill/core/grammar/rules`) | `allRules` (≥25) + grouped rule exports | **PENDING** | Directory absent. Slot at `packages/core/package.json:12`. Merge `db56457` on tip only. |
| readability (`@quill/core/readability`) | `sentenceStats`, `fleschReadingEase`, `fleschKincaidGrade`, `analyzeReadability`, result types | **PENDING** | Directory absent. Slot at `packages/core/package.json:13`. Merge `d16ab1d` on tip only. |
| ai (`packages/core/ai/Provider.ts`) | `interface Provider { rewrite, tone }`, `class NullProvider` → `"AI not connected"`, nothing else | **PRESENT** | `Provider.ts:1-14` exactly. Exposed as `@quill/core/ai` (`packages/core/package.json:15`). |
| cache (`@quill/core/cache`) | `createChecker(check, options?): Checker` with ~120 ms debounce, newest wins, text cache, unchanged-prefix skip | **PRESENT** | `packages/core/cache/index.ts:2`; `createChecker.ts:25` (120 ms default), `:45` (factory), `:49,70-74` (cache), `:57-99` (prefix skip), `:129-142` (debounce/newest wins), `:145-152` (`clear`). |
| content (`apps/extension/content`) | `buildDecorationPlan`, `issueToRange` from `logic.ts`; `start()`/`stop()` observing textarea, `[contenteditable]`, `.ark-apa-container`; non-mutating overlay | **PARTIAL** | `logic.ts:32` & `:46` exports present; `index.ts:129` & `:159` export `start`/`stop`; `fields.ts:12-14` includes all three selectors; `overlay.ts:51,87` `pointerEvents='none'`, `:1-5,215-225` overlay-only writes. **Blocked by F2:** `index.ts` never calls `start()` and no entry file exists, so none of this runs in the built extension. |
| cards (`apps/extension/cards`) | `renderSuggestionCard(issue, handlers)` with `onAccept`/`onIgnore`/`onAddToDictionary` sending contract messages | **PRESENT** | `renderSuggestionCard.ts:39`; `CardHandlers` at `handlers.ts:9-14`; `createContractHandlers` at `:39-61`. Ignore/Add send `IGNORE_ISSUE`/`ADD_WORD` (`:50-59`); Accept uses injected `applyReplacement` because the contract has no accept message — see F6. Escape closes (`:58-64`). |
| popup (`apps/extension/popup`) | `popup.html`, `options.html`, Settings + dictionary via messages, literal "AI not connected" | **PRESENT** | `popup.html`, `options.html`; store `store.ts:64-128` using `GET_SETTINGS`/`SET_SETTINGS`/`ADD_WORD`; transport `messages.ts:17-22`; literal in both HTML files `:11` and `ui.ts:97`. |
| gmail (`apps/extension/gmail`) | `isGmailCompose`, `observeGmailCompose`, `README.md` | **PRESENT** | `gmail/index.ts:9-10`; `detect.ts:79`, `observe.ts:22`; `gmail/README.md:1-72`. |
| gdocs (`apps/extension/gdocs` + `docs/DECISIONS.md`) | Working prototype + decision record | **PENDING** | Directory and `docs/DECISIONS.md` absent. Merge `853f94c` on tip only. |
| mac shell (`apps/mac/shell`) | Tauri config with tray icon + Cmd+Shift+.; TS bridge mapping shortcut to action | **PRESENT** | `tauri.conf.json:15-19` (`systemTray.iconPath`, `globalShortcut: "Cmd+Shift+."`); `bridge/shortcut.ts:14,65-72,89-104`; Rust registers the same accelerator (`src-tauri/src/main.rs:31-34`). |
| mac selection (`apps/mac/selection`) | Swift AX helper speaking NDJSON: `get_selection` → `{text,start,end}`, `replace_selection` → `{ok:true}`; protocol contract test | **PRESENT** | `main.swift:136-170` (NDJSON loop + both commands via Accessibility API at `:54-132`); `protocol.ts:11-38,73-110`; `protocol.test.ts` (9 tests); `PROTOCOL.md`, `README.md`, `build.sh`. |
| mac ui (`apps/mac/ui`) | Results panel rendering issues, readability, "AI not connected" + happy-dom tests | **PENDING** | Directory absent. Merge `7731e36` on tip only. Note `apps/mac/shell/tauri.conf.json:6` already points `distDir` at `../ui/dist`, which has no source in this snapshot. |
| site (`apps/site`) | Static `index.html`, `install.html`, `privacy.html` + `docs/{README,INSTALL,PRIVACY}.md` + `LICENSE` | **PRESENT** | `apps/site/*.html`; `docs/README.md`, `INSTALL.md`, `PRIVACY.md`; `LICENSE` (MIT). Required claims present (e.g. `apps/site/index.html:26-54`); `site.test.ts` (10 tests) and `a11y.test.ts` (18 tests) pass. |
| (extra, not in §5) core facade (`@quill/core/facade`) | `createQuillCheck(options)` DI facade | **PRESENT** | `packages/core/facade/index.ts:54-74`, `types.ts`, `combine.ts`; export slot `packages/core/package.json:14`. Defaults to no-op injected checkers (`:19-20`) — see F4. |

**§5 summary (this snapshot): 10 PRESENT, 1 PARTIAL, 5 PENDING** (spell, rules, readability,
gdocs, mac ui; plus the associated `docs/DECISIONS.md`). The lead's declared export subpaths in
`packages/core/package.json:10,12,13` currently point at directories that do not exist here —
they will resolve once the pending worktrees merge, but an import of `@quill/core/spell`,
`@quill/core/grammar/rules` or `@quill/core/readability` fails in this snapshot.

---

## 3. Numbered findings

### F1 — HIGH — `CHECK_RESULT` never reaches the underlines (PENDING: Q14 item 1)

- `apps/extension/background/index.ts:385` replies to `CHECK_REQUEST` only via
  `sendResponse(response)`; it never broadcasts `CHECK_RESULT` with `runtime.sendMessage`.
- `apps/extension/content/index.ts:54` does `void Promise.resolve(runtime.sendMessage(message))
  .catch(...)` — the resolved response is discarded. The content's only `CHECK_RESULT` handler is
  `handleMessage` registered on `runtime.onMessage` (`:76-95`, `:141`), which the background never
  triggers.
- Net effect: `renderPlan` (`:94`) is never called from a real background, so no underlines appear.
  The passing e2e harness uses a mock chrome channel and does not exercise this mismatch.
- Assigned to **Q14** (`docs/TASKS.md:244-246`): consume the `sendMessage` response while keeping
  the `onMessage` listener. Already queued; not a failure of the content agent in isolation.

### F2 — HIGH — Content controller is never started; no load-time entry (PENDING: Q14 item 2)

- `apps/extension/manifest.json:17-24` loads `content/index.ts` as the content script.
- `apps/extension/content/index.ts:9` explicitly says "The lead's bundle entry should call
  `start()` once when the script loads"; `start()` (`:129`) and `stop()` (`:159`) are only exported,
  never invoked at module scope. `apps/extension/content/entry.ts` does not exist in this snapshot.
- `apps/extension/scripts/build.mjs:74-77` compiles `content/index.ts` (and would need updating to
  compile a new `entry.ts`).
- Net effect: even after F1 is fixed, the observers/listeners in `start()` are never installed.
- Assigned to **Q14 item 2** (`docs/TASKS.md:247-251`), which explicitly notes the required
  lead-owned manifest change (`content/entry.ts` instead of `content/index.ts`).

### F3 — MEDIUM — Manifest references a CSS file that does not exist (OPEN in this snapshot; already fixed upstream)

- `apps/extension/manifest.json:21` lists `"css": ["content/underline.css"]`.
- No `apps/extension/content/underline.css` exists (directory listing: only `fields/logic/overlay/index`
  plus tests). The build copies static assets verbatim (`apps/extension/scripts/build.mjs:93-98`),
  so the dist manifest points at a missing file.
- Practical impact is limited because all overlay styling is inline (`overlay.ts:48-94`), but a
  manifest referencing a missing resource is still a defect.
- Note: the current `quill-v2` tip already contains `16ab9d5 fix: remove nonexistent underline.css
  from content script` (plus Q11 manifest-audit `3e2ec40`), so this is resolved outside this
  snapshot.

### F4 — HIGH — No real checker is wired into the background; extension yields zero issues (PENDING: dependent areas + lead wiring)

- `apps/extension/background/checker.ts:19-27`: `checkIssues()` returns `[]` unconditionally;
  `createLocalChecker` (`:43-55`) is a synchronous stub with no cache.
- `createBackground` defaults `checkFn` to this stub (`background/index.ts:232`).
- The real facade `packages/core/facade/index.ts:54-74` is dependency-injected with `NOOP`
  defaults (`:19-20,58-60`) and is not imported by the background anywhere.
- Combined with F1/F2, the product currently cannot produce a single issue end-to-end, even though
  the core engine/facade modules are individually well tested. This is expected scaffolding
  pending the spell/rules/readability merges and the lead's real-engine wiring; `quill-v2` tip has
  queued Q15–Q18 (`1c899e3`) for exactly this.

### F5 — LOW — Site "View source docs" link escapes the site root (OPEN)

- `apps/site/index.html:39`: `<a href="../../docs/README.md">View source docs</a>`.
- From `apps/site/` this resolves into the repo's `docs/` folder when browsing the checkout, but
  breaks when `apps/site` is published as a standalone static site (the link climbs above the
  web root). `apps/site/a11y.test.ts` only rejects remote URLs, so it passed. Low severity; easy
  follow-up for the site-docs area.

### F6 — INFORMATIONAL — Cards "Accept" does not send a contract message; SPEC §5 wording is loose

- `docs/SPEC.md:119-121` says all three handlers send "the contract messages", but the `Message`
  union (`apps/extension/shared/messages.ts:28-36`) has no apply-replacement/accept message.
- `apps/extension/cards/handlers.ts:27-32,46-48` documents this and routes `onAccept` through an
  injected `applyReplacement(value, issue)` callback; `onIgnore`/`onAddToDictionary` do send
  `IGNORE_ISSUE`/`ADD_WORD` (`:50-59`). This is a sound interpretation, but the spec text could be
  clarified. No code change required by this review.

### F7 — INFORMATIONAL / PENDING — Six §5 areas absent from this snapshot

- `packages/core/spell`, `packages/core/grammar/rules`, `packages/core/readability`,
  `apps/extension/gdocs`, `apps/mac/ui`, `docs/DECISIONS.md` are missing; corresponding exports in
  `packages/core/package.json:10,12,13` and `apps/mac/shell/tauri.conf.json:6` are unsatisfied here.
- Marked PENDING per instruction; merges exist on `quill-v2` tip (`0c7f29c`/`e5ef419`, `db56457`,
  `d16ab1d`, `853f94c`, `7731e36`) but were not part of the reviewed source.

### F8 — INFORMATIONAL — Legacy AI/server packages remain in the repository

- `packages/engine/**` (e.g. `src/ai/analyzer.ts`, `src/rules/languagetool.ts`, `src/server.ts`)
  and `packages/extension/**` (old MV2-style extension with SSE/AI rewrite) still contain model
  and HTTP-server code that would violate §2 constraints 1–4 if shipped.
- They are excluded by `pnpm-workspace.yaml:1-3` (`packages/core`, `apps/*`) and by the compliance
  scan (`packages/core/audit/compliance.test.ts:29-36`). No current violation, but keep them out of
  the build/publish path and consider removing or clearly archiving them before release.

### F9 — INFORMATIONAL — Q6 guardrail scope leaves a coverage gap

- `packages/core/audit/compliance.test.ts:52-58` scans only `.ts`/`.tsx` and skips `*.test.*`; the
  `SCAN_ROOTS` list (`:31-36`) also excludes `.mjs` build scripts, HTML, CSS, Swift and Rust.
- Independent greps of those file types found no violations today, so this is not a current defect.
  A future remote asset in HTML/CSS or network call in a build script / helper would not be caught
  by Q6 alone (site HTML is partly covered by Q9's `a11y.test.ts`).

---

## 4. Bottom line

- **SPEC §2:** 8/8 constraints PASS for the v2 source present in this worktree, with the legacy
  package caveat recorded (F8).
- **SPEC §5:** the merged modules that exist are faithful to their declared APIs and are backed by
  focused tests; five subsystems (plus the gdocs decision record) are not in this snapshot and are
  marked PENDING (F7).
- **Highest-value next actions:** land Q14's `CHECK_RESULT` response consumption and the
  `start()` load-time entry (F1, F2), then wire the real facade/engine into the background (F4),
  and reconcile the missing manifest CSS reference (F3 — already fixed on `quill-v2` tip).
- `pnpm check` passes on this snapshot (26 files / 199 tests). This review changed no code, config
  or other document; only `docs/REVIEW.md` was written.
