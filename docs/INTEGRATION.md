# Quill v2 — Integration audit (Q8)

Read-only audit of the contracts that are **actually merged** at base
`31169f4`, for the lead's final cross-package wiring (tasks Q1/Q2/Q4 and the
still-running folder owners). This document records code-level facts and the
exact steps needed to produce a loadable product. It does not change any code.

## 0. Status legend (as of HEAD `31169f4`)

**Merged / present** (audited below):

- `packages/core/src/{types,index}.ts` (shared contract types),
  `packages/core/grammar/engine/**` (`runRules`, `createEngine`, `sortIssues`,
  `dedupeIssues`, `resolveOverlaps`), `packages/core/cache/**`
  (`createChecker`), `packages/core/ai/Provider.ts` (`Provider`, `NullProvider`).
- `apps/extension/shared/messages.ts`, `apps/extension/manifest.json`,
  `apps/extension/content/**`, `apps/extension/cards/**`,
  `apps/extension/gmail/**`, `apps/extension/popup/**`.
- `apps/mac/shell/**` (Tauri bridge + Rust), `apps/mac/selection/**`
  (Swift helper + NDJSON protocol), `apps/site/**`.

**Pending / NOT merged — do not assume these exist yet:**

| Path                                | Owner / task                         |
| ----------------------------------- | ------------------------------------ |
| `packages/core/spell/**`            | core-spell (task 1) / Q7 browser fix |
| `packages/core/grammar/rules/**`    | core-rules (task 3)                  |
| `packages/core/readability/**`      | core-readability (task 4)            |
| `packages/core/facade/**`           | Q2 core-facade                       |
| `apps/extension/background/**`      | Q1 integration-lead                  |
| `apps/extension/scripts/**`         | Q1 integration-lead (build scripts)  |
| `apps/mac/ui/**`                    | mac-ui (task 14)                     |
| `apps/mac/integration/**`           | Q4 mac-integration                   |

Anything described as "pending" below is a contract expectation from
`docs/SPEC.md` / `docs/TASKS.md`, not verified code.

---

## 1. Content script does NOT auto-start — the built entry must call `start()`

Fact: `apps/extension/content/index.ts` exports `start()` (line 129) and
`stop()` (line 159). Both are idempotent. The module only defines the
controller; **importing it has no side effect that starts observing or
listening**. The file's own header says: "The lead's bundle entry should call
`start()` once when the script loads" (line 9). Unit tests call `start()`
manually (`apps/extension/content/index.test.ts:118` etc.).

At the same time `apps/extension/manifest.json:17-24` registers the content
script as `js: ["content/index.ts"]` with `run_at: document_idle`. Loading that
file as-is would register nothing observable — no underlines would ever be
drawn.

Wiring step:
1. Give the content bundle a dedicated entry (e.g.
   `apps/extension/scripts/content-entry.ts`, Q1-owned) that does:
   `import { start } from '../content/index'; start();` (optionally also hook
   `stop()` on `pagehide`/`beforeunload`).
2. Emit that entry to JS and point `manifest.content_scripts[0].js` at the
   built JS file (see §7 / Fix 8 — the manifest currently points at a `.ts`
   file, which Chrome cannot execute).

---

## 2. `CHECK_RESULT` must be broadcast via `chrome.runtime.onMessage`, not `sendResponse`

Fact: the content controller sends `{ type: 'CHECK_REQUEST', requestId, text }`
(`content/index.ts:43-58`) and listens for results with
`chrome.runtime.onMessage.addListener(handleMessage)`
(`content/index.ts:138-145`). `handleMessage` (lines 76-95):

- ignores anything that is not `type === 'CHECK_RESULT'`;
- looks up the field in `pendingByRequest` **by the exact `requestId`** from the
  request;
- re-requests if the field text changed while the check was in flight;
- otherwise calls `renderPlan(field, buildDecorationPlan(text, issues))`.

It never inspects a `sendResponse` callback and the listener returns
`undefined` (it does not signal an async reply). The test mock models the
listener as `(message: unknown) => void` and delivers results by invoking all
listeners (`content/index.test.ts:7, 27-34, 135-141`).

By contrast, the **popup** transport does use a reply callback:
`apps/extension/popup/messages.ts:17-23` calls
`chrome.runtime.sendMessage(message, response => …)`. The store's `load()`
(`popup/store.ts:80-87`) expects a `SETTINGS_RESULT` reply; `update()` /
`addWord()` / `removeWord()` send `SET_SETTINGS` / `ADD_WORD` fire-and-forget.

Wiring step (background, Q1):
- On `CHECK_REQUEST`, produce `{ type: 'CHECK_RESULT', requestId, issues }`
  reusing the **same `requestId`** and **broadcast** it with
  `chrome.runtime.sendMessage(result)` so the content listener receives it.
- **Flag the mismatch:** if the background instead answers only via
  `sendResponse(checkResult)` on the `CHECK_REQUEST` listener, the content
  script will never see it (it does not use that callback) and no underlines
  will appear. Broadcast is mandatory.
- For popup messages, use `sendResponse` as expected: reply to `GET_SETTINGS`
  with `SETTINGS_RESULT` (containing the full `Settings` incl.
  `personalDictionary`); persist `SET_SETTINGS` patches and `ADD_WORD` in
  `chrome.storage`. A broadcast `CHECK_RESULT` will also reach the popup's
  `onMessage` scope only if it registers one (it does not), so no conflict.
- `DEFAULT_SETTINGS.locale` is `'en-GB'` and both `en-GB`/`en-US` are valid
  (`shared/messages.ts:18-26`); pass the stored locale into `CheckContext`.

---

## 3. Popup / options HTML reference compiled `./popup.js` and `./options.js`

Facts:

- `apps/extension/popup/popup.html:12` →
  `<script type="module" src="./popup.js"></script>`
- `apps/extension/popup/options.html:12` →
  `<script type="module" src="./options.js"></script>`
- Both pages also load `./style.css` (present at `popup/style.css`) and mount
  into `<main id="quill-root">`; both contain the literal text
  "AI not connected".
- Source entries are `popup/popup.ts` and `popup/options.ts` (they are
  currently identical: build a store from `chromeSendMessage`, render UI,
  `store.load()`). `popup/index.ts` is only a barrel of `messages/store/ui`,
  not an HTML entry.
- `manifest.action.default_popup = "popup/popup.html"` and
  `manifest.options_page = "popup/options.html"` (`manifest.json:12-16`).

Wiring step (Q1 build): bundle `popup/popup.ts → popup/popup.js` and
`popup/options.ts → popup/options.js` as ES modules, preserving the relative
`./` paths and copying `popup/style.css` into the same output directory. Keep
the script tags as `type="module"` (the extension CSP is
`script-src 'self'; object-src 'self'`).

---

## 4. Spell dictionaries: `?raw` imports require an esbuild loader rule

Pending, but mandated by task Q7 (TASKS.md:217-222) and SPEC §5: the reworked
`packages/core/spell/**` will load Hunspell `.aff`/`.dic` files from the
`dictionary-en-gb` / `dictionary-en-us` packages using static
`import dic from '…/en_US.dic?raw'`-style imports, declared through a local
ambient `declare module '*?raw'` `.d.ts` inside the spell folder. Vite/Vitest
inline `?raw` as strings natively (typecheck uses `moduleResolution: Bundler`
and `verbatimModuleSyntax: true`, so the ambient declaration is required for
`tsc`).

Wiring step (Q1 build, esbuild is already a `devDependency` in the lead-owned
root `package.json`):
- Add an esbuild plugin that **strips the `?raw` suffix** from dictionary
  import specifiers before resolution, and load `.aff` / `.dic` with the
  **text loader** (`loader: { '.aff': 'text', '.dic': 'text' }`, or a plugin
  namespace returning `{ contents, loader: 'text' }`). `nspell` must receive
  the raw dictionary strings.
- Keep this fully offline: no `fetch`/XHR, no network loader. Do not import any
  `node:fs`/`node:path` in the spell folder (that was the reason for Q7).
- If the plugin is missing, bundling fails on `?raw` specifiers or `nspell`
  receives module objects instead of strings — spelling checks silently break.

---

## 5. Core facade → background checker wiring (pending modules)

The facade (`packages/core/facade/**`, Q2) is to expose
`createQuillCheck(options)` (TASKS.md:199-201). It should compose the merged
APIs plus the pending modules:

- spell (pending, `@quill/core/spell`): `createSpellChecker(locale?) →
  SpellingChecker` with `checkWord`, `suggest`, `check(context): Issue[]`,
  `dispose()`.
- grammar engine (merged, `@quill/core/grammar/engine`):
  `runRules(context, rules)`, `createEngine(rules).check(context): CheckResult`,
  `sortIssues`, `dedupeIssues`, `resolveOverlaps`.
- rules (pending, `@quill/core/grammar/rules`): `allRules: Rule[]` (≥ 25) plus
  grouped rule arrays.
- readability (pending, `@quill/core/readability`):
  `sentenceStats`, `fleschReadingEase`, `fleschKincaidGrade`,
  `analyzeReadability(text): ReadabilityResult` (emits `readability` issues).
- cache (merged, `@quill/core/cache`): `createChecker(check, options?) →
  Checker`, where the raw `check(text, fromIndex)` may return `Issue[]` or a
  full `CheckResult`; `Checker` is `{ request(text, onResult), flush(text),
  clear() }`, debounce default 120 ms, newest request wins, cache keyed by
  text, unchanged-prefix reuse.
- AI seam: `packages/core/ai/Provider.ts` exports only `Provider` and
  `NullProvider` (returns the exact string `"AI not connected"`). The UI must
  display that literal rather than calling a model.

Background flow (Q1):
1. Build the raw check function: create a `CheckContext` from `text`, stored
   `locale`, a `PersonalDictionary` backed by the stored
   `personalDictionary: string[]`, and feature flags from `Settings`
   (`checkSpelling`, `checkGrammar`, `checkStyle`). Run spell `check`, engine
   `createEngine(allRules).check`, and readability issues; concatenate issues
   (the engine already de-dupes/sorts/resolves overlaps within its own set —
   re-run `sortIssues`/`dedupeIssues` if the facade merges cross-module sets).
2. Wrap with `createChecker` to debounce/cache and return a `CheckResult`
   (`{ text, issues }`).
3. On `CHECK_REQUEST`, call `flush(text)` (or `request` with a callback) and
   broadcast `{ type: 'CHECK_RESULT', requestId, issues: result.issues }` per
   §2. `Issue` offsets must remain absolute 0-based `[start, end)` into the
   original text so `buildDecorationPlan` lines up with the editor.
4. On `IGNORE_ISSUE`, persist `{ ruleId, start, end }` so subsequent checks
   filter that issue. On `ADD_WORD`, **normalize to lowercase** and add to the
   stored dictionary (see §7). On `SET_SETTINGS`, merge and persist; on
   `GET_SETTINGS`, reply with `SETTINGS_RESULT`.

**Ownership conflict:** `packages/core/package.json` (lead-owned) currently
exports `.`, `./spell`, `./grammar/engine`, `./grammar/rules`, `./readability`,
`./ai`, `./cache` — there is **no `./facade` export**. Q1/Q2 must ask the lead
to add `"./facade": "./facade/index.ts"` (see Fix 5).

---

## 6. Mac flow: shell shortcut → selection helper → checker → UI panel

Merged shell + selection code, verified chain:

1. **Global shortcut.** Tauri v1 has no config field for global shortcuts. The
   `tauri` config declares the `systemTray` template icon; the accelerator
   `Cmd+Shift+.` is registered at runtime in `src-tauri/src/main.rs` with
   `global_shortcut_manager().register(...)`, which on fire emits the local
   Tauri event `SHORTCUT_EVENT = "quill://shortcut"` with the accelerator string
   as payload. Constants match the TS bridge (`shortcut.ts:14,17`); the webview
   listens on that event and runs the local TypeScript engine.
2. **TS bridge.** `createShortcutBridge(ports, onSelection)`
   (`apps/mac/shell/bridge/shortcut.ts:89-104`) listens on `quill://shortcut`,
   maps payload `Cmd+Shift+.` → action `'check-selection'`
   (`mapShortcutToAction`, lines 65-72), invokes the Tauri command
   `CHECK_SELECTION_COMMAND = 'check_selection'` (line 20), and narrows the
   result to `SelectionResult { text, start, end }` (lines 74-83). Ports
   (`listen`, `invoke`) are injected for tests.
3. **Rust helper bridge.** `src-tauri/src/commands.rs:36-69`: `check_selection`
   spawns the local helper at `../../selection/quill-selection` (relative to
   `src-tauri`, i.e. `apps/mac/selection/quill-selection`, built by
   `apps/mac/selection/build.sh`), writes one NDJSON line
   `{"cmd":"get_selection"}` to stdin, reads one response line, and parses it
   into `Selection { text, start, end }` via `serde_json`. Pure local IPC —
   no network crates.
4. **Swift helper.** `apps/mac/selection/main.swift:136-171` loops over stdin
   lines; `get_selection` → `{ text, start, end }` (UTF-16 offsets,
   `text === value.slice(start, end)`), `replace_selection` → `{ ok: true }`,
   failures → `{ error: "…" }` (`accessibility_not_authorized`,
   `selection_unavailable`, etc.). The wire shapes are mirrored by
   `apps/mac/selection/protocol.ts` + `PROTOCOL.md` and tested by
   `protocol.test.ts`.
5. **Checker → UI (pending).** Q4 (`apps/mac/integration/**`) must take the
   `SelectionResult`, build a `CheckContext`, run the same core facade as §5,
   and feed issues/readability into the mac-ui results panel (task 14,
   `apps/mac/ui/**`, pending), which must show issues grouped by category and
   the "AI not connected" state. Applying a fix would use the helper's
   `replace_selection` command.

Known gaps in this chain are recorded as Fixes 6 and 10 below.

---

## 7. Other concrete mismatches, missing messages, and ownership conflicts

Each item is a concrete finding with a numbered **proposed fix**. None of
these files were edited by this audit.

### Fix 1 — Content entry never calls `start()` (blocker; §1)

`content/index.ts` has no auto-start; the manifest loads a module with no side
effects. **Fix:** Q1 adds a built content entry that imports and calls `start()`
once, and repoints the manifest at its JS output.

### Fix 2 — `CHECK_RESULT` delivery mismatch (blocker; §2)

Content uses `onMessage` + `requestId`, not `sendResponse`. A background that
replies only through `sendResponse` produces zero underlines; it must broadcast
`CHECK_RESULT` with the original `requestId`. Popup messages, conversely, need
`sendResponse` (`SETTINGS_RESULT`). **Fix:** implement both paths as described
in §2 and add an integration assertion that a `CHECK_REQUEST` yields an
`onMessage`-delivered `CHECK_RESULT` with an identical `requestId`.

### Fix 3 — Popup/options HTML → JS outputs (blocker; §3)

HTML references `./popup.js` / `./options.js`, but only `.ts` sources exist.
**Fix:** Q1 build emits both JS files next to the HTML (and copies
`style.css`); keep the HTML files byte-for-byte as shipped.

### Fix 4 — Dictionary loader config (blocker once spell lands; §4)

No build config strips `?raw` or sets a text loader for `.aff`/`.dic` today
(the only `esbuild` trace is a devDependency added in `10a868e`; no build
script exists). **Fix:** add the esbuild plugin/loader before wiring spell into
the background, else the bundle fails to resolve `?raw` or `nspell` gets the
wrong value.

### Fix 5 — Missing `./facade` export (ownership conflict; §5)

`packages/core/package.json` is lead-owned and has no `./facade` subpath, yet
Q2 writes `packages/core/facade/**` and Q1 will import it. **Fix:** lead adds
`"./facade": "./facade/index.ts"` to the exports map (and a matching
`tsconfig.base.json` path is unnecessary because `@quill/core/*` already maps
to `packages/core/*`). Do not edit `package.json` from a subagent.

### Fix 6 — Mac error propagation is lost (concrete mismatch; §6)

The Swift helper can answer `get_selection` with `{"error":"…"}`
(`main.swift:150-161`), but Rust `commands.rs:67-69` always parses stdout as
`Selection`; an error line becomes a Rust `Err(String)`. The TS bridge then
drops it because `isSelectionResult` is false (`shortcut.ts:99-101`), and
`onSelection` has no error callback — the user gets no feedback on missing
Accessibility permission or empty selection. **Fix:** define a discriminated
result in the protocol (e.g. `{ ok: true, selection } | { ok: false, error }`),
parse it in Rust, and have the bridge surface errors to the mac-ui panel.

### Fix 7 — Suggestion cards and ignore/add-word are unwired; no apply message

`renderSuggestionCard` / `createContractHandlers` are referenced only by their
own tests and `cards/index.ts`; the content controller never renders a card and
supplies no `applyReplacement` callback. `IGNORE_ISSUE` and `ADD_WORD` are sent
by `cards/handlers.ts:49-58` but no merged code handles them. Also:
`onAccept` is **local-only** (no `REPLACE`/`APPLY` message exists in
`shared/messages.ts`), while content deliberately never mutates user text —
accepting a fix needs a deliberate owner decision. **Fix:**
(a) wire the card into the content controller after `renderPlan` and pass an
`applyReplacement` callback; (b) background handles `IGNORE_ISSUE` (persist
suppressions) and `ADD_WORD` (persist); (c) decide and document whether
replacement stays local (content-script edit) or needs a new message type — if
a new message is needed, the lead must add it to the lead-owned
`shared/messages.ts`. Note the normalization mismatch: cards send
`issue.original` verbatim while popup sends `trim().toLowerCase()`
(`popup/store.ts:97-107`); the background must normalize both.

### Fix 8 — Manifest points at `.ts` files and a nonexistent CSS file (blocker)

`apps/extension/manifest.json:9,20,21` references
`background/index.ts`, `content/index.ts`, and `content/underline.css`. Chrome
cannot execute TypeScript, and `content/underline.css` **does not exist** in
the repo (overlay styles are applied inline in `content/overlay.ts:48-56,
83-94`, so the CSS is functionally unnecessary). **Fix:** Q1 emits JS outputs
and repoints `background.service_worker` and `content_scripts[].js` at `.js`
files, and either removes the `css` entry or ships the file. Manifest edits are
lead-coordinated (Q1).

### Fix 9 — `isMessage` is a loose guard

`shared/messages.ts:39-41` only checks `'type' in value`. The content handler
then reads `message.requestId` / `message.issues` unvalidated; a malformed
broadcast `CHECK_RESULT` could throw inside `buildDecorationPlan`. **Fix:**
validate `requestId: string` and `issues: Issue[]` at the boundary (in the
background producer, and defensively in the content handler). Low priority.

### Fix 10 — `AI_STATUS` message is declared but unused

No merged code sends or handles `AI_STATUS`; all UIs hard-code "AI not
connected" (`cards/renderSuggestionCard.ts:9`, `popup.html:11`,
`options.html:11`). **Fix:** either have the background emit `AI_STATUS` on
request and let UIs render from it, or remove it to avoid a dead contract entry
(lead-owned message file).

### Fix 11 — Stale v1 artifacts contradict the v2 contract

`packages/engine/**`, `packages/extension/**`, and `docs/CONTRACT.md` describe a
local **HTTP server** (`127.0.0.1:8730`), SSE rewrites, LanguageTool, and LLM
models/keys — the exact opposite of SPEC §2 (no servers, no network, no AI
models). They are excluded from `tsconfig.json` / `vitest.config.ts`, so
`pnpm check` passes, but they are a compliance and confusion hazard in a
shipped repo and a false positive for the Q6 audit. **Fix:** lead removes or
clearly quarantines/renames these legacy trees and docs before release. (No
subagent should edit them under this task.)

---

## Appendix A — merged message contract (lead-owned `shared/messages.ts`)

```
CHECK_REQUEST   { requestId: string, text: string }              content -> background
CHECK_RESULT    { requestId: string, issues: Issue[] }           background -> content (broadcast via onMessage)
ADD_WORD        { word: string }                                 cards / popup -> background
IGNORE_ISSUE    { ruleId: string, start: number, end: number }   cards -> background
GET_SETTINGS    {}                                               popup -> background
SETTINGS_RESULT { settings: Settings }                            background -> popup (sendResponse)
SET_SETTINGS    { patch: Partial<Settings> }                      popup -> background
AI_STATUS       { connected: false, label: 'AI not connected' }   declared, unused
```

`Settings`: `{ enabled, locale: 'en-GB'|'en-US', personalDictionary: string[],
showUnderlines, checkGrammar, checkSpelling, checkStyle }`. Popup word removal
is expressed as a `SET_SETTINGS` patch with the full dictionary — there is no
`REMOVE_WORD` message.

## Appendix B — verification note

`pnpm install --offline` then `pnpm check` was run at HEAD `31169f4` after
`node_modules` was found missing: typecheck, ESLint, and Vitest all pass
(**18 test files / 131 tests**). No source or config file was modified by this
audit; the only change is the addition of `docs/INTEGRATION.md`.
