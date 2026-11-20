# Quill v2 — Task board

Read `docs/SPEC.md` first. It is the contract. The rules in its §2 apply to every
task, including the folder rules and the no-AI rule.

Legend: **Deps** are tasks whose public API must exist before this task can
compile against it. In the first wave every agent works from the same scaffold
commit and codes against the contracts in `docs/SPEC.md` §4–5, so deps are
interfaces, not running code.

---

## Wave 1 — the 15 launch tasks

### 1. core-spell

- **Goal:** Offline spell checker using `nspell` with `en-GB` and `en-US`
  Hunspell dictionaries bundled from the `dictionary-en-*` packages. Exposes
  `createSpellChecker(locale?)` per SPEC §5. Skips words in the personal
  dictionary; emits `spelling` issues with suggestions via `nspell.suggest`.
- **Allowed files:** `packages/core/spell/**` only.
- **Acceptance tests:** real misspellings found in both locales; correctly
  spelt words and personal-dictionary words skipped; suggestions non-empty for
  a known misspelling; issue offsets slice the original text; no network call
  (no `fetch` anywhere in the folder). `pnpm check` passes.
- **Deps:** none (uses `@quill/core` types from scaffold).

### 2. core-grammar

- **Goal:** Declarative rule engine: `runRules`, `createEngine`, `sortIssues`,
  `dedupeIssues` per SPEC §5. Must handle overlapping issues deterministically
  and never mutate the input context.
- **Allowed files:** `packages/core/grammar/engine/**` only.
- **Acceptance tests:** runs a fixture rule set; overlaps resolved by priority
  (error > warning > suggestion > info, then longer match); duplicate issues
  removed; output sorted by `start`; empty rule list returns `[]`; `pnpm check`.
- **Deps:** none.

### 3. core-rules

- **Goal:** 25+ grammar and style rules using the `Rule` type: repeated words,
  passive voice, long sentences, weak words, punctuation and capitalisation,
  plus common grammar/confused-word rules. Export `allRules` and groups.
- **Allowed files:** `packages/core/grammar/rules/**` only.
- **Acceptance tests:** at least 25 distinct exported rules (assert count);
  each rule has a test proving a positive and a negative case with exact
  offsets; no `any`; `pnpm check`.
- **Deps:** `@quill/core` types (engine rules are data, no runtime import needed).

### 4. core-readability

- **Goal:** Sentence/word/syllable statistics and Flesch Reading Ease +
  Flesch–Kincaid grade, plus `analyzeReadability(text)` emitting `readability`
  issues for very hard-to-read passages.
- **Allowed files:** `packages/core/readability/**` only.
- **Acceptance tests:** known reference text yields expected Flesch score
  (tolerance +/-1); handles empty text, one word, abbreviations, and newlines
  without NaN/Infinity; issue offsets valid; `pnpm check`.
- **Deps:** none.

### 5. core-ai-slot

- **Goal:** Create exactly `packages/core/ai/Provider.ts` with the `Provider`
  interface (`rewrite(text, style)`, `tone(text)`) and `NullProvider` returning
  `"AI not connected"`. Plus a test. Nothing else — no SDKs, no models, no
  network code, no other files.
- **Allowed files:** `packages/core/ai/**` only.
- **Acceptance tests:** `NullProvider.rewrite/tone` resolve to the exact string
  "AI not connected"; grep-style review shows no HTTP/SDK/AI imports; `pnpm
check`.
- **Deps:** none.

### 6. core-perf

- **Goal:** `createChecker(check, options?): Checker` with debouncing (~120 ms,
  newest wins), results cache keyed by text, and incremental re-check of an
  unchanged prefix. No timers left running after `clear()`.
- **Allowed files:** `packages/core/cache/**` only.
- **Acceptance tests:** fake-timer debounce test; identical text served from
  cache; unchanged prefix not re-checked; `clear()` prevents stale callbacks;
  `pnpm check`.
- **Deps:** none.

### 7. ext-underline

- **Goal:** Content script that finds `<textarea>`, `[contenteditable]`, and
  Gmail's editor, tracks focus/selection, requests checks from the background,
  and underlines issues with an overlay that never changes the user's text.
  Export pure `buildDecorationPlan` / `issueToRange` from `logic.ts`.
- **Allowed files:** `apps/extension/content/**` only.
- **Acceptance tests:** happy-dom tests for identifying editable fields and
  computing decoration ranges from issues; overlay is `pointer-events:none`;
  sends `CHECK_REQUEST` with the contract shape; no direct model/engine import;
  `pnpm check`.
- **Deps:** `@quill/core` types and `@quill/extension/shared/messages`.

### 8. ext-cards

- **Goal:** Suggestion cards anchored near an underlined issue with Accept,
  Ignore, and "Add to dictionary" actions that send the contract messages.
  Show "AI not connected" in the rewrite area.
- **Allowed files:** `apps/extension/cards/**` only.
- **Acceptance tests:** happy-dom tests render a card for a sample issue;
  accept/ignore/add fire the right message types; keyboard Escape closes;
  `pnpm check`.
- **Deps:** `@quill/core` types and shared messages.

### 9. ext-popup

- **Goal:** Extension popup + options page: enable/disable, locale (en-GB /
  en-US), check toggles, personal dictionary add/remove, all persisted through
  `chrome.storage` via the background messages. Clear "AI not connected" note.
- **Allowed files:** `apps/extension/popup/**` only.
- **Acceptance tests:** happy-dom tests for settings load/save and dictionary
  add/remove using the contract messages; `pnpm check`.
- **Deps:** shared messages contract.

### 10. ext-gmail

- **Goal:** Gmail compose integration: detect the compose editor (`div[aria-label="Message Body"]`
  / `.ark-apa-container` / contenteditable inside Gmail), observe it for
  navigation, and feed it to the generic underline layer. Must not rely on
  outside selectors or private Gmail APIs.
- **Allowed files:** `apps/extension/gmail/**` only.
- **Acceptance tests:** happy-dom tests against a Gmail-like fixture for
  `isGmailCompose` and `observeGmailCompose`; README documents the approach;
  `pnpm check`.
- **Deps:** shared messages contract; may import helpers from
  `apps/extension/content` **only if** they exist (optional; prefer standalone).

### 11. ext-gdocs

- **Goal:** Research Google Docs support (it paints text on a canvas, so normal
  DOM underlining fails) and prototype the best offline option. Write the
  reasoning, options considered, and chosen approach in `docs/DECISIONS.md`.
- **Allowed files:** `apps/extension/gdocs/**` and `docs/DECISIONS.md` only.
- **Acceptance tests:** working prototype with tests; `docs/DECISIONS.md`
  explains why the approach was chosen and its limits; no network calls;
  `pnpm check`.
- **Deps:** `@quill/core` types.

### 12. mac-shell

- **Goal:** Tauri menu-bar app scaffold: `tauri.conf.json` with a system-tray /
  menu-bar icon and a global shortcut Cmd+Shift+., a Rust command that runs the
  selection helper, and a TS bridge module mapping the shortcut event to a
  "check selection" action. Offline only.
- **Allowed files:** `apps/mac/shell/**` only.
- **Acceptance tests:** TS test verifies the shortcut-to-action mapping and
  config declares tray + shortcut; Rust code reviewed for correctness (no
  HTTP/network crates); `pnpm check` passes for the TS part.
- **Deps:** none.

### 13. mac-selection

- **Goal:** Swift accessibility helper using the macOS Accessibility API to
  read the system-wide selected text and replace it. Speaks newline-delimited
  JSON on stdin/stdout: `{"cmd":"get_selection"}` ->
  `{"text":...,"start":...,"end":...}`; `{"cmd":"replace_selection","text":...}`
  -> `{"ok":true}`. Include a build script and protocol docs.
- **Allowed files:** `apps/mac/selection/**` only.
- **Acceptance tests:** Swift source reviewed; a TS protocol-contract test
  validates example request/response JSON shapes; README documents permissions
  (Accessibility) and protocol; `pnpm check`.
- **Deps:** none.

### 14. mac-ui

- **Goal:** Results panel for the Mac app showing spelling/grammar/style issues,
  readability, and an explicit "AI not connected" state. Preact component +
  happy-dom tests.
- **Allowed files:** `apps/mac/ui/**` only.
- **Acceptance tests:** renders issues grouped by category; apply/ignore
  callbacks; empty state; "AI not connected" visible; `pnpm check`.
- **Deps:** `@quill/core` types.

### 15. site-docs

- **Goal:** Static landing page, install guide, privacy page, README, install
  and privacy docs, and an MIT `LICENSE`. Content must state: free, private,
  open-source, local-only, no telemetry, no network, rule-based, AI slot coming
  later.
- **Allowed files:** `apps/site/**`, `docs/README.md`, `docs/INSTALL.md`,
  `docs/PRIVACY.md`, `LICENSE` only.
- **Acceptance tests:** HTML files are valid and contain the required claims;
  MIT license text present; a small TS test reads the files and asserts the
  required phrases; `pnpm check`.
- **Deps:** none.

---

## Queued tasks (assigned when a slot frees up)

- **Q1 integration-lead** — Wire core modules into the MV3 background service
  worker; add an offline build script (bundle TS -> JS) so the extension loads;
  build the `@quill/core` facade. Owns `apps/extension/background/**`,
  `apps/extension/scripts/**`, `packages/core/src/engine.ts`, and manifest edits
  (coordinated by lead).
- **Q2 core-facade** — `createQuillCheck(options)` facade combining spell +
  rules engine + readability + cache, with integration tests. Owns
  `packages/core/facade/**`.
- **Q3 e2e** — Playwright/happy-dom end-to-end tests: load extension, type in a
  normal textarea and a Gmail fixture, verify underlines + cards; Mac shortcut
  simulation. Owns `apps/extension/e2e/**`, `apps/mac/e2e/**`.
- **Q4 mac-integration** — Connect Tauri shell, Swift helper, and UI panel into
  a working flow with tests. Owns `apps/mac/integration/**`.
- **Q5 polish** — Replace the legacy root `README.md` with the offline Quill v2
  README (links to docs/README.md, INSTALL, PRIVACY, SPEC, TASKS) and add
  `docs/POLISH.md` (accessibility, performance and privacy checklist).
  Owns `README.md` and `docs/POLISH.md` only.
- **Q6 compliance-audit** — A Vitest guardrail that scans shipped TS/TSX source
  under `packages/core`, `apps/extension`, `apps/mac`, `apps/site` (excluding
  `*.test.*`, node_modules and dist) and asserts there is no `fetch(`,
  `XMLHttpRequest`, `WebSocket`, `axios`, Ollama/LanguageTool/LLM SDK import,
  and that `packages/core/ai/Provider.ts` is the only AI seam returning
  "AI not connected". Owns `packages/core/audit/**` only.
- **Q7 spell-browser-fix (review fix)** — Rework `packages/core/spell/**` so no
  `node:fs` / `node:module` / `node:path` is used. Load the `.aff`/`.dic` files
  with static `?raw` imports from the `dictionary-en-*` packages (declared in a
  local ambient `.d.ts`), which Vite/Vitest inline as strings. Must remain fully
  offline and keep the SPEC §5 API and all 18 tests. Report that the esbuild
  build script must strip `?raw` and use a text loader for `.aff`/`.dic`.
- **Q8 integration-audit** — Read-only audit of the merged contracts; write
  `docs/INTEGRATION.md` listing the exact wiring steps and any mismatches found
  (content `start()` call, background CHECK_RESULT delivery vs onMessage,
  popup HTML -> compiled JS outputs, dictionary loader config, facade wiring).
  Owns `docs/INTEGRATION.md` only. Do not edit code.
- **Q9 site-a11y** — Accessibility and offline-asset audit of the static site:
  add `apps/site/a11y.test.ts` asserting each HTML page has a title, lang,
  labelled landmarks and no remote `src`/`href` assets. Owns that one file.
- **Q10 spec-review** — Independent read-only review of all merged code against
  `docs/SPEC.md`. Write `docs/REVIEW.md` with numbered findings and a pass/fail
  per hard constraint. Owns `docs/REVIEW.md` only; do not edit code.
- **Q11 manifest-audit** — Add `apps/extension/manifest.test.ts` asserting the
  MV3 manifest has empty `host_permissions`, a restrictive CSP, no remote URLs,
  and that every referenced local file exists in the repo. Owns that one file.
- **Q12 perf-smoke** — Add `apps/extension/perf.test.ts` smoke-testing that the
  cached checker and grammar engine handle a large document within a generous
  time budget and that `clear()` releases timers. Owns that one file.
- **Q13 third-party-notices** — Add `docs/THIRD_PARTY.md` listing bundled
  offline dependencies and their licences (nspell, dictionary-en-gb,
  dictionary-en-us, preact, Tauri/Swift toolchain), with MIT/BSD attribution.
  Owns that one file.
- **Q14 runtime-wiring-fix** — Fix three concrete integration defects found in
  review: (1) the background replies to CHECK_REQUEST via `sendResponse`, but
  `apps/extension/content/index.ts` ignores that response and waits on
  `runtime.onMessage`, so CHECK_RESULT never reaches the underlines — consume
  the `sendMessage` response as well as keeping the onMessage listener;
  (2) add a content entry that calls `start()` once on load (the controller does
  not auto-start) — create `apps/extension/content/entry.ts` and report the
  manifest change needed (`content/entry.ts` instead of `content/index.ts`);
  (3) make `apps/extension/scripts/build.mjs` strip the `?raw` query and use a
  text loader for `.aff`/`.dic` so Q7's static dictionary imports bundle for
  the browser. Allowed files: `apps/extension/content/entry.ts`,
  `apps/extension/content/index.ts`, `apps/extension/content/index.test.ts`,
  `apps/extension/scripts/build.mjs`, `apps/extension/scripts/build.test.ts`.
  Do NOT edit the manifest (lead-owned) — report the exact change.
- **Q19 wire suggestion cards** — The built content script paints underlines but
  never mounts `renderSuggestionCard`, so the shipped extension has no
  Accept/Ignore/Add-to-dictionary flow. Wire it into the content layer:
  allowed files `apps/extension/content/suggestions.ts` (new),
  `apps/extension/content/index.ts`, `apps/extension/content/index.test.ts`,
  `apps/extension/content/suggestions.test.ts`. On a CHECK_RESULT with issues,
  show a card anchored near the active field; Accept applies the chosen
  replacement to the textarea/contenteditable locally, Ignore and Add-to-
  dictionary use `createContractHandlers` contract messages; Escape/close
  removes it. Never mutate user text except on explicit Accept. No model/network
  code. Run `pnpm check`; commit.
- **Q15 real-engine-wiring** (start only after Q7 merges) — Replace the
  placeholder background checker with the real offline engine: import
  `createSpellChecker` (`@quill/core/spell`), `createEngine` + `allRules`
  (`@quill/core/grammar/engine`, `@quill/core/grammar/rules`),
  `analyzeReadability` (`@quill/core/readability`) and `createQuillCheck`
  (`@quill/core/facade`); expose one `checkText(text, locale, personalDictionary)`
  used by the background controller. Allowed: `apps/extension/background/checker.ts`,
  `apps/extension/background/checker.test.ts`, `packages/core/engine/**`.
- **Q16 e2e-real-rules** — Add `apps/extension/e2e/real-checks.test.ts` only.
  Drive the real merged rule engine, readability and facade through the local
  harness: assert a repeated-word grammar issue and a long-sentence style issue
  are produced with valid offsets, rendered into a card, and that Ignore/Add
  messages fire. Do not import `@quill/core/spell` (still being reworked).
- **Q17 mac-panel-adapter** — Add `apps/mac/integration/ui-adapter.ts` and
  `apps/mac/integration/ui-adapter.test.ts` only. Implement the `ResultsUI`
  interface from `types.ts` using the merged Preact `ResultsPanel` from
  `apps/mac/ui/src`; happy-dom test that `render(result)` mounts the panel and
  Apply/Ignore callbacks reach the supplied handlers.
- **Q18 core-algorithms-review** — Read-only deep review of the merged core
  algorithms (rules, readability, engine, cache, facade). Write
  `docs/REVIEW-core.md` with numbered, concrete correctness findings and a
  severity for each. Owns that one file; do not edit code.

---

## Wave 2 — offline "Grammarly-style" premium features

All Wave 2 work must obey SPEC §2 and the new SPEC §9. Worktrees already
contain the new shared types, messages, exports and manifest side-panel entry.
**Do not import a sibling Wave 2 core subpath that another agent is writing** —
all new core modules are standalone and consume only `@quill/core` shared types.

### W1 core-scoring

- **Goal:** `scoreWriting(input): ScoreSet` per SPEC §9.3. Explainable 0–100
  clarity/engagement/delivery/overall from issue density, sentence variety and
  word choice; clamp and never return NaN.
- **Allowed:** `packages/core/scoring/**`.
- **Acceptance:** reference texts produce sensible ordered scores; empty text is
  finite; every score in [0,100]; issue-heavy text scores lower; `pnpm check`.

### W2 core-advanced-rules

- **Goal:** `advancedRules: Rule[]` with >= 12 rules: wordiness, sentence-length
  variety, weak verbs, redundant phrases, vocabulary repetition and UK/US
  consistency. Export groups too.
- **Allowed:** `packages/core/grammar/advanced/**`.
- **Acceptance:** >= 12 distinct stable IDs; every rule has positive and
  negative tests with `original === text.slice(start,end)`; no throw on unusual
  input; `pnpm check`.

### W3 core-tone

- **Goal:** `detectTone(text): ToneResult` heuristic using local word lists and
  punctuation. No model/network.
- **Allowed:** `packages/core/tone/**`.
- **Acceptance:** formal/friendly/confident/hesitant/neutral cases detected;
  confidence in [0,1]; evidence words appear in the input; empty text neutral;
  `pnpm check`.

### W4 core-analytics

- **Goal:** `textStats`, `goalProgress`, `recordWords`, `weeklyStats`,
  `currentStreak` per SPEC §9.3. Local in-memory helpers only.
- **Allowed:** `packages/core/analytics/**`.
- **Acceptance:** known text produces exact word/char/sentence/paragraph counts
  and reading time; goal progress 0–100; weekly/streak logic tested with fake
  dates; `pnpm check`.

### W5 core-goals

- **Goal:** `applyGoals(issues, goals)`, `goalAdherence(issues, goals)`,
  `describeGoals(goals)` per SPEC §9.3.
- **Allowed:** `packages/core/goals/**`.
- **Acceptance:** formality/audience/domain/intent changes filter or down-rank
  issues deterministically; adherence in [0,100]; no input mutation;
  `pnpm check`.

### W6 core-insights

- **Goal:** `buildInsights(input): InsightsPayload` — pure aggregation of the
  values described in SPEC §9.3.
- **Allowed:** `packages/core/insights/**`.
- **Acceptance:** category counts sum to issueCount; scores/tone/stats passed
  through; goalAdherence clamped; no NaN; no sibling imports; `pnpm check`.

### W7 ext-sidepanel

- **Goal:** Grammarly-like side panel: score dials, category filters, issue
  cards with explanations, tone, goals selectors, analytics, and the literal
  "AI not connected" rewrite area.
- **Allowed:** `apps/extension/sidepanel/**` (include `sidepanel.html`).
- **Acceptance:** happy-dom tests render scores, filter categories, show goal
  controls and tone; reacts to `INSIGHTS_RESULT`/`CHECK_RESULT` messages; no
  network; `pnpm check`.

### W8 ext-rewrite

- **Goal:** Full-sentence rewrite card using the existing `Provider` seam:
  accept a `Provider` (default `NullProvider` from `@quill/core/ai`), call
  `rewrite`/`tone`, display the result or "AI not connected".
- **Allowed:** `apps/extension/rewrite/**`.
- **Acceptance:** happy-dom tests show the placeholder with NullProvider, show
  an injected provider's output, handle loading/error states; no SDK/network;
  `pnpm check`.

### W9 mac-insights

- **Goal:** Panel component rendering `InsightsPayload` with score dials, tone,
  analytics and "AI not connected".
- **Allowed:** `apps/mac/insights/**`.
- **Acceptance:** happy-dom tests render scores/tone/stats, empty state and AI
  placeholder; no model/network; `pnpm check`.

### W10 background-insights-wiring

- **Goal:** Handle `GET_GOALS`/`SET_GOALS`/`INSIGHTS_REQUEST` in the MV3
  background and compute insights with the real core modules (`@quill/core/analytics`,
  `/scoring`, `/tone`, `/goals`, `/insights`), passing the canonical
  `goalAdherence` into `buildInsights`. Forward `APPLY_REPLACEMENT` to the active
  tab over local `chrome.tabs.sendMessage`. Keep existing message behaviour.
- **Allowed:** `apps/extension/background/**`, `apps/extension/engine/**`.
- **Acceptance:** tests for goals persistence and INSIGHTS_RESULT using the real
  modules; `pnpm check`.

### W11 sidepanel-accept-wiring

- **Goal:** Make the side panel's Accept actually edit the active editor: the
  panel emits `APPLY_REPLACEMENT` and the content script applies it using the
  same safe editor-edit path as suggestion cards (verify `issue.original` before
  mutating).
- **Allowed:** `apps/extension/sidepanel/store.ts`, `apps/extension/sidepanel/ui.ts`,
  `apps/extension/sidepanel/store.test.ts`, `apps/extension/sidepanel/ui.test.ts`,
  `apps/extension/content/index.ts`, `apps/extension/content/index.test.ts`,
  `apps/extension/content/suggestions.ts`.
- **Acceptance:** tests cover the emitted message and the content-side edit;
  no network/AI code; `pnpm check`.

---

## Wave 3 — remove the remaining limits

All work is offline and rule-based; see SPEC §10. New shared types and messages
already exist in the scaffold commit.

File ownership below is DISJOINT. Do not edit any file owned by another task.

### Y1 core + background persistence

- **Goal:** Add `exportWordLog()` / `hydrateWordLog(entries)` to
  `packages/core/analytics`; background persists the word log in
  `chrome.storage.local`, rehydrates on startup, records words from real checks,
  includes `analytics` in `INSIGHTS_RESULT`, supports `GET_ANALYTICS` /
  `ANALYTICS_RESULT`, and forwards `EDITOR_TEXT` locally to extension pages.
- **Allowed:** `packages/core/analytics/**`, `apps/extension/background/**`,
  `apps/extension/engine/**`.
- **Acceptance:** restart-safe persistence with fake storage; finite analytics
  payload; existing background behaviour intact; `pnpm check`.

### Y2 content mirror + Gmail

- **Goal:** Content script broadcasts `EDITOR_TEXT` on input/focus; mount
  `observeGmailCompose` from the content entry and register observed Gmail
  editors with the generic controller.
- **Allowed:** `apps/extension/content/index.ts`, `apps/extension/content/entry.ts`,
  `apps/extension/content/index.test.ts`, `apps/extension/gmail/**`.
- **Acceptance:** happy-dom tests for EDITOR_TEXT emission and Gmail compose
  underline/card flow; `pnpm check`.

### Y3 Google Docs integration

- **Goal:** Mount the Docs adapter on Docs pages from a new content-side module;
  render its issue plan in a local panel (no inline squiggles); apply fixes with
  a clipboard-copy fallback when synthetic input is blocked.
- **Allowed:** `apps/extension/gdocs/**`, `apps/extension/content/gdocsPanel.ts`,
  `apps/extension/content/gdocsPanel.test.ts`, `docs/DECISIONS.md`.
- **Acceptance:** happy-dom Docs fixture tests for read -> issue plan -> panel
  and copy fallback; decision doc updated; `pnpm check`.

### Y4 side panel live + analytics display

- **Goal:** Side panel consumes `EDITOR_TEXT` to auto-check and render insights
  from the active editor instead of its own textbox, and displays the persisted
  analytics summary from `INSIGHTS_RESULT` / `ANALYTICS_RESULT`.
- **Allowed:** `apps/extension/sidepanel/**`.
- **Acceptance:** happy-dom tests prove external editor text updates issues and
  scores, and weekly words/streak/today render; `pnpm check`.

### Y5 Mac insights hosting

- **Goal:** Host the results and insights panels in the Tauri window with data
  from local IPC; add a small offline webview bundle entry.
- **Allowed:** `apps/mac/**` EXCEPT `apps/mac/insights/src/**` (read-only reference).
- **Acceptance:** `cargo check` passes; happy-dom test mounts both panels with a
  sample InsightsPayload; `pnpm check`.

### Y6 issue navigation

- **Goal:** Suggestion cards show "n of N" with next/previous controls over all
  issues in the current check result.
- **Allowed:** `apps/extension/cards/**`, `apps/extension/content/suggestions.ts`,
  `apps/extension/content/suggestions.test.ts`.
- **Acceptance:** happy-dom tests navigate issues and keep Accept/Ignore working;
  `pnpm check`.

### Y7 readability syllable fix

- **Goal:** Correct the silent-`e` + suffix undercount in the syllable heuristic
  without changing the public API.
- **Allowed:** `packages/core/readability/**`.
- **Acceptance:** regression tests for makes/takes/gives/moves/uses/hopes and the
  existing Flesch reference still within tolerance; `pnpm check`.

### Y8 single TypeScript engine for Mac

- **Goal:** SPEC §2.2 requires all checking to be deterministic TypeScript.
  Y5 added a duplicate Rust rule engine in the Tauri shell. Remove it: the Rust
  side may only read the system selection through the local Swift helper. The
  webview must compute issues and insights with the real `@quill/core` modules
  (engine, analytics, scoring, tone, goals, insights) in TypeScript.
- **Allowed:** `apps/mac/webview/**`, `apps/mac/shell/src-tauri/src/commands.rs`,
  `apps/mac/shell/src-tauri/src/main.rs`.
- **Acceptance:** no rule/checking logic remains in Rust; webview tests prove
  local TS checks produce issues/insights; `cargo check` and `cargo test` pass;
  `pnpm check` passes.

---

## Bug sweep — read-only reviews, then fixes

Each R-task is READ-ONLY and owns exactly one report file. It must find concrete,
reproducible bugs with file:line evidence and a proposed fix. No speculative
style nits.

- **R1 core algorithms** — `packages/core/{spell,grammar,readability}/**`.
  Report `docs/BUGS-core-algorithms.md`.
- **R2 core infrastructure** — `packages/core/{cache,facade,engine,analytics,scoring,tone,goals,insights,ai}/**` and `src/types.ts`.
  Report `docs/BUGS-core-infra.md`.
- **R3 extension background** — `apps/extension/{background,engine,shared}/**`.
  Report `docs/BUGS-background.md`.
- **R4 extension UI** — `apps/extension/{content,cards,popup,sidepanel}/**`.
  Report `docs/BUGS-extension-ui.md`.
- **R5 extension adapters** — `apps/extension/{gmail,gdocs,rewrite}/**`.
  Report `docs/BUGS-adapters.md`.
- **R6 Mac app** — `apps/mac/**` (TS, Rust, Swift, webview).
  Report `docs/BUGS-mac.md`.
- **R7 integration/build** — manifest, `scripts/build.mjs`, owned-file
  boundaries, message-contract consistency, cross-package wiring.
  Report `docs/BUGS-integration.md`.
- **R8 privacy/folder rules** — verify no network/AI/telemetry, no secrets, no
  out-of-repo access, no folder-rule violations in any shipped source.
  Report `docs/BUGS-privacy.md`.

---

## 2026-11-17 — five-lane "make it genuinely good" pass (lead plan)

Owner: lead (this session). Branch: `quill-v2`. Engine work stays in
`/Users/ops/quill-engine` (branch `engine`, HEAD `97853f3`); UI/app work stays
in `/Users/ops/quill`. Engine enters this repo only via `git merge engine`.

Five parallel lanes, disjoint files:

1. **Engine accuracy** (engine repo): grow the eval corpus past 204 items
   (grammar, spelling, punctuation, agreement, word choice, clarity, tone,
   student essays); raise precision/recall on the weakest categories with no
   regression; before/after table in `docs/engine/EVALS.md`.
2. **Engine speed** (engine repo): instrument short/2k/10k-word latency,
   time-to-first-underline and memory; ship incremental paragraph re-check,
   caching and stale-check cancellation; first underline < 150 ms on a
   paragraph edit; record numbers in `docs/engine/EVALS.md`.
3. **Extension UI** (UI repo): calm, fast underlines / cards / side panel —
   consistent spacing and type, keyboard accept/dismiss, ignore everywhere,
   undo after accept, dark mode, no layout jumps; before/after screenshots.
4. **Site adapters** (UI repo): Gmail, Docs, textarea, contenteditable
   (Notion/Outlook style), long documents; fix underline drift, lost
   cursor/selection and text corruption; an e2e test per fix.
5. **Integration + Mac** (UI repo): verify the merged tree, full suite,
   Mac shortcut/panels/permissions, both builds, Rust checks, headless
   smoke test; merge `quill-v2` into `main`; update the STATUS docs and
   `FINAL_REPORT.md`.

Rules: one heavy command (build/typecheck/test) at a time across all lanes;
`NODE_OPTIONS=--max-old-space-size=3072`; wait if free RAM < 20%. No force
push, no history rewrite, no secrets. Fast model is Claude Haiku 5.5;
hard rewrites use Opus 5.5; never Grok 4.20. Anything needing the owner
goes in the final report's Owner section.

### 2026-11-17 — five-lane pass: result (lead)

All five lanes delivered and were integrated into `quill-v2`:

| Lane                | Branch               | Commit    | Outcome                                                                                                  |
| ------------------- | -------------------- | --------- | -------------------------------------------------------------------------------------------------------- |
| 1 Engine accuracy   | `wt/engine-accuracy` | `8a8c718` | 204 → 274 eval items; offline harness P/R/F1 93.6/65.4/77.0 → 100/100/100 (SIMULATED, not full-pipeline) |
| 2 Engine speed      | `wt/engine-speed`    | `bb37fb8` | 10k cold 205.7 → 128.7 ms; paragraph edit 17.2 → 14.3 ms (<150 ms target); bounded caches + cancellation |
| 3 Extension UI      | `wt/ui-cards`        | `38b793b` | keyboard accept/dismiss, ignore-everywhere, undo, dark mode; 10 before/after screenshots                 |
| 4 Site adapters     | `wt/ui-adapters`     | `eb28566` | 8 adapter defects fixed; 22/22 new e2e tests (16 failed before fixes)                                    |
| 5 Integration + Mac | `wt/integration-mac` | `0b44628` | full gate green; real headless-Brave extension + webview smoke tests pass                                |

Engine work entered this repo via `git merge engine` (merge `7962d11`). Lead
also wired `UNDO_REPLACEMENT` and persisted rule-wide `IGNORE_RULE` end to end
(`84f97b5`). Final gate on the merged tree: `pnpm check` 74 files / 820 tests,
`pnpm format:check`, both builds, `cargo check`/`cargo test` (7), compliance
guardrail (6), and `./verify-headless.sh` all PASS. Dated details are in
`STATUS-extension.md`, `STATUS-engine.md` and `FINAL_REPORT.md`.

### 2026-11-17 — backlog: dictionary import/export + goals end to end

Branch `develop/backlog-dictionary-goals`.

- **Personal dictionary import/export.** Added pure helpers
  (`apps/extension/popup/dictionary.ts`) that parse one-word-per-line .txt
  files (also commas/semicolons/spaces), de-duplicate case-insensitively, cap
  size, and export a stable sorted snapshot. The settings store gained
  `importDictionary()` (one `SET_SETTINGS` write, added/skipped counts) and
  `exportDictionary()`. The options UI now has Import .txt / Export .txt
  buttons, a status line, and injectable local file helpers for deterministic
  tests. No network; export uses a local Blob/anchor download.
- **Goals actually change suggestions.** The background now runs
  `@quill/core/goals` `applyGoals()` on every check result, so audience,
  formality, domain, intent and tone filter or down-rank presentation issues
  end to end; correctness is never weakened. The side panel shows a plain
  language summary of the active goals and that guarantee.
- **Verification:** `pnpm check` 75 files / **836 tests** pass,
  `pnpm format:check` pass, extension build pass, both headless smoke tests
  pass (4 underlines / 1 overlay; both Mac panels render, no JS errors).

### 2026-11-17 — held-out engine accuracy audit

Engine commit `4532847`, merged into `main` as `b38c6be`. Added 36 unseen eval
items (20 fresh mistakes, 16 clean near-miss prose) plus `heldout.test.ts`.
Honest local-rule baseline: 16/20 (80%) recall, 100% precision, 16/16 clean
pass. After general spelling fixes: **19/20 (95%) recall, 100% precision,
16/16 clean pass, 100% offset validity**. One deliberate open miss (`Your
using`) is documented rather than fixed with an over-broad `your + -ing` rule.
This supersedes the corpus-matched 100% headline as the trustworthy number;
full-pipeline AI+LanguageTool evaluation still needs the owner.

### 2026-11-17 — frozen 200-item held-out v2 + full pipeline

Engine `5c9dba3`, merged to `main` as `3fea3de`. Fresh independent set under
`packages/engine/evals/heldout-v2/` (120 mistakes + 80 clean, exact offsets,
hash/version freeze test), harness with per-category P/R/F1, clean false-flag
rate, offset validity and latency, three configs. Final quoted numbers:
rules P91.7/R9.4/F1 17.1, rules+LT P84.8/R57.3/F1 68.4, full (Haiku 5.5)
**P87.6/R84.6/F1 86.1**, clean false flags 0/4.8/6.0%, offsets 100%.
A tuning-set wordiness fix was rejected and reverted after it raised clean
false flags; recorded in `evals/tuning/README.md`. Details in EVALS.md,
STATUS-engine.md and FINAL_REPORT.md.

### 2026-11-17 — AI-written signal + precision-first accuracy (plan)

User direction: add a local, explainable **AI-written signal** (low / medium /
high likelihood with evidence), never claimed as proof; and keep improving
accuracy "best achievable, honest" using only the tuning set, rejecting any
fix that raises clean false flags on the frozen held-out v2 set.

Lanes (disjoint files):

1. `packages/core/ai-detection/**` — deterministic local detector + types.
2. `apps/extension/engine/insights.ts` + `apps/extension/sidepanel/**` — wire
   the signal into insights and render it in the side panel.
3. Engine `packages/engine/src/ai-detection/**` + additive optional fields on
   `/check` and `/check/fast`, with `docs/engine/AI_DETECTION.md`.
4. Engine accuracy: fresh tuning-only rules for the weakest categories,
   precision gate on clean near-misses.

One build/test at a time via the shared lock. Final gate: engine build + tests,
frozen-v2 harness (accept only if clean false flags do not rise), UI check,
format, builds, smoke tests, then merge into `main`.

#### Result (2026-11-17)

Delivered and merged into `main`: UI `559997b`, engine `d2afebe`. Local
AI-written detector in core + engine with an exact non-proof disclaimer and a
side-panel section; 12 tuning-only accuracy rules. Frozen v2: rules
P91.7→95.2 / R9.4→17.1 / F1 17.1→29.0 at 0% clean flags; full
P87.6→88.3 / R84.6→83.8 / F1 86.1→86.0 at 6% clean flags (unchanged);
spelling R75→100, capitalization R70→80. Verified: engine 158 tests, UI 856
tests, format, both builds, both headless smoke tests — all PASS. Weakest
remaining category: run-on fragments (R44%). See STATUS-engine.md,
STATUS-extension.md and FINAL_REPORT.md §10.

### 2026-11-17 — "Make it sound human" rewrite

UI commit `8d179fb`, merged to `main`. Deterministic `@quill/core/humanize`
transforms formulaic prose (connectives, hedges, contractions, fillers) with a
change report and an explicit non-guarantee disclaimer. Additive
`REPLACE_DOCUMENT` message applies the rewrite to the active editor only when
text has not drifted, through the safe edit path, with Undo. Side-panel button
shows change count, preview and disclaimer. Detector demo: high 0.73 → low
0.23 (surface signals only, not a detector-fooling claim). Verified: 891 tests,
format, builds, smoke tests PASS. See FINAL_REPORT.md §11.

### 2026-11-17 — serial precision-first continuation completed

- Engine `5158845`, imported into main via `git merge engine` (`4c602d4`).
  Fresh frozen-v2 full baseline P88.6/R86.3/F1 87.4 → **P90.3/R87.2/F1 88.7**;
  clean flags 6.0→3.6%, upstream failures/retries 0. Rules unchanged at
  95.2/17.1/29.0; rules+LT 84.8/57.3/68.4 → **87.0/57.3/69.1**, clean flags
  4.8→2.4%. Frozen data unchanged; zero new tuning/frozen exact overlaps.
- Combined hard negatives **43/44 clean (97.7%)**. Real cold HTTP `/check`
  **200/200 complete**, P/R/F1 **90.6%**, **3322 ms p95**, **0 HTTP errors**;
  post-workload health ok/rules/ai true. Component-only Haiku p95 remains
  4117 ms; it is a separate measurement. Run-on recall remains 5/9 (55.6%).
- Fixed LT logging deadlock (unread child stdout) and drained health bodies;
  tests cover 8 MiB child output and repeated large-body health probes. Eval
  failures now retry and remain visible. Shared LT filtering removes optional
  advice on casual text and protects code/technical terms.
- UI `5ad988c`: extension-page edits target the mirrored editor rather than
  the panel tab. Three regression tests. Headless essay/email/tweet checks
  pass underlines, accept/dismiss, AI signal + disclaimer, humanize + exact Undo.
  Test profiles are removed after browser exit. Both smoke tests pass.
- Verification: engine **191 tests / 25 files**, UI **894 tests / 77 files**,
  typecheck/lint, engine/extension/webview builds green. Full numbers and scope
  (offline apps UI vs legacy HTTP client): `docs/FINAL_REPORT.md` §12.
- Owner only: rewrite fallback wording, Accessibility permission, logged-in
  site checks, signing/notarization. No owner actions attempted; no subagents
  or pushes, and no protected home configuration touched.

Final `pnpm format:check`: **PASS**.

---

## Bugs 2026-11-18

Found by driving the extension as a real student (new
`packages/extension/test/e2e/student-flow.spec.ts`, 10 tests, mock + real
engine) plus both headless smokes and direct engine probes. Severity: P0
broken, P1 feels bad, P2 polish.

### P1 (fixed) — false tense flags on clean bare-present sentences

- **Repro (student-visible):** with the real engine running, type
  `I recieve teh letter.` in any field, open the side panel, click
  **Fix all correctness**. The sentence is corrected, the re-check runs, and
  the now-correct sentence is immediately flagged again:
  `receive → received` ("Verb Tense Consistency", "Use the past tense to
  describe a past action"). The Fix-all loop never clears.
- **Repro (direct):** `POST /check` with
  `{"text":"I receive the letter."}` → 1 correctness suggestion
  (`receive→received`), stable across runs. Same for
  `"I receive your email."` and `"I receive it."`; NOT triggered for longer
  sentences with context (`"I receive the letter and reply the same day."`),
  so the trigger is short, context-free simple present.
- **Root cause:** the shared AI prompt had no tense-evidence guard; the fast
  model invented a past context for a bare present-tense verb.
- **Fix (engine `938e4b8`, tuning-set discipline only):** one boundary
  sentence in the shared system prompt ("Never change a verb's tense without
  time evidence in the text itself…"), new hard negatives + positives in
  `evals/tuning/tense-present.ts`, regression tests in
  `tests/prompts.test.ts` and `tests/tuning-tense-present.test.ts`. The
  real-engine sidepanel spec that exposed the bug passes unchanged.
- **Frozen v2 gate (same-day baseline → after):** full pipeline
  P 89.4 → 89.6, R 86.3 → 88.0, F1 87.8 → 88.8, clean flags 4.8 → 3.6%,
  upstream errors 0 → 0. Precision did not drop and clean flags fell, so the
  change is kept. Direct probes after the fix: all clean items clean, all
  tense positives still flagged.

### P2 (open, by design) — undo after Fix all is stepwise

After **Fix all correctness** applies N fixes, each Ctrl/Cmd+Z peels one fix
per press; the exact original text returns after N presses (verified on the
real engine; regression spec added), but a single undo of the whole batch
would feel better. A batch would need one-edit semantics per adapter, which
risks caret/selection behaviour — recorded as polish, not attempted.

### P2 (open, cosmetic) — cold-start health briefly reports `ai:false`

Right after `launchctl kickstart -k gui/$(id -u)/local.quill.engine`, the
first `/health` calls can report `"ai":false` for roughly ten seconds before
self-healing to `ai:true`. The proxy is reachable the whole time; the first
probe (1500 ms budget) races proxy warm-up. Harmless for the UI (offline
state keys on connection refused, not this), but a warmer first probe or a
short-lived cached `true` would remove the flicker.

### P2 (naming gap, not a bug) — "essay mode" does not exist

The morning checklist lists an essay mode; neither extension has one. The
closest today: goal presets (formality/domain) and the engine's essay-register
few-shot examples. A one-click "Essay" preset is a STEP 2 candidate.

### Closed while hunting (test hardening, not product bugs)

- `callEngine` timeout/offline/abort branches had no unit coverage — added
  `packages/extension/test/unit/engine-timeout.test.ts` (6 tests, fake
  timers, stubbed fetch).
- The mock engine gained a test-only `fastDelayMs` knob so a degraded fast
  path can be exercised (used by the new student-flow spec to prove the full
  check still delivers underlines while `/check/fast` hangs).

### Flows exercised and passing (both mock and real engine unless noted)

5,000-word essay (checks, mid-document typing, no errors); large paste via
real clipboard; fast typing during an in-flight check (value stays exact);
undo/redo after accepting an inline fix; tab switching mid-check; engine
away mid-session (calm offline card, recovery without reload); degraded fast
path; side panel at 320 px in light and dark (no overflow, theme applied);
personal dictionary (underline removed, word persisted); emoji/CJK text
(geometry + accept); Fix all + stepwise exact undo; underlines, accept and
dismiss on essay/email/tweet (smoke); AI-written signal + disclaimer, Make it
sound human + exact Undo (smoke); rewrite/tone streaming (real mode);
per-site off; Google-Docs-like contenteditable, iframe textarea, editor
adapters (existing suites, both modes); Mac webview panels, no JS errors
(smoke); apps/extension side panel at 320 px light/dark (ad-hoc probe, clean).

---

## Improvements 2026-11-18 (STEP 2 — planned before building)

Chosen from the morning list after probing each candidate's current state.
Built one at a time; every engine change goes through `evals/tuning` only
and must keep frozen-v2 precision flat-or-better and clean flags
flat-or-lower.

1. **Citation and quote guard (engine + both clients).** Confirmed gap:
   `POST /check` flags deliberate misspellings inside quotation marks
   (`she wrote "I definately wont forget this day"` → 2 flags), quoted source
   text ("the goverment response was slow" → 1), a book title in a reference
   list ("Teh Case for Slower News" → 1), and a mentioned-as-a-word token
   (`See "recieve" in chapter three` → 1). Correcting a quote corrupts cited
   material. Plan: a protected-span pass (double/single-quoted runs,
   reference-list lines) applied to local rules, LanguageTool and AI
   suggestions alike in the shared merge; tuning items for each pattern;
   unit tests.
2. **Run-on/fragment recall (engine accuracy).** The weakest frozen-v2
   category (5/9, 55.6%). Plan: fresh tuning positives + clean near-misses,
   prompt boundary additions and/or one narrow deterministic rule, gated on
   the frozen set; reject on any clean regression.
3. **Explain card: one-line why + example (engine + extension UI).**
   `/explain` currently returns one prose paragraph with no structure. Plan:
   additive optional `why` (one short sentence) and `example` fields on the
   explain response, rendered as labelled rows under the paragraph; the
   popover then always shows "why it's wrong, plus an example".
4. **Per-document stats strip: average sentence length + grade (engine +
   sidepanel).** The panel shows words, reading time, characters, sentences
   and a 0–100 readability score. Missing: average sentence length and a
   school-grade band. Plan: engine adds optional `avgSentenceWords` and
   `gradeBand` to `stats`; the sidepanel renders two extra stat tiles.
5. **Keyboard flow: Tab to the next flag (extension).** The inline card
   today: Tab accepts, Esc dismisses; there is no way to move to the next
   flag from the keyboard. Plan: Tab cycles to the next underline (scrolls
   it into view, shows its card), Enter accepts, Esc dismisses; the old
   Tab-accept binding moves to Enter; affected specs updated as a deliberate
   behaviour change, not a loosening.

Not chosen, with reasons: **casual/slang nitpicks** — the 44 hard negatives
already pass 97.7% (≥ 95% target) and today's tense fix removed a clean-text
false-flag class; **/check p95 < 4 s** — it is model-bound (4.37 s today) and
the one cheap lever, prompt compression, previously cost 1.7 recall points
and was rejected.

### Result (2026-11-18, all five delivered)

1. **Quote guard — shipped** (engine `a7ecbce`). Direct `/check` probes:
   quoted misspellings, quoted source text, reference-list titles and
   mentioned-as-word tokens all stay clean; mistakes outside quotes are
   still caught. Frozen v2 full: clean flags fell across every post-change
   run. Unit (12) + integration (4) + contract (1) regression tests.
2. **Run-on recall — shipped** (engine `35a009c`). Deterministic held-out
   run-on/fragment recall 1/9 → 2/9; rules R 17.1 → 17.9 overall; the
   full-pipeline run-on category stays AI-noisy (4–6/9 across runs). One
   intermediate false positive ("Although it was chilly, we were
   unprepared.") was caught by an existing clean control and fixed before
   shipping.
3. **Explain why+example — shipped** (engine `760e6b7`, UI `7f8f2dd`).
   Both the inline card and the side panel render labelled "Why:" and
   "Example:" rows; verified against the live engine in a browser.
4. **Stats strip — shipped** (same commits). "Avg. sentence" and
   "Reading level" tiles, local fallback before the full check.
5. **Keyboard flow — shipped** (UI `7f8f2dd`). Tab cycles to the next flag,
   Enter accepts, Esc dismisses; affected specs updated as a deliberate
   behaviour change.

---

## Bug hunt 2026-11-20

Fresh baseline before any fixes. Both trees clean (main `cf3f802`, engine
`0a22906`, already merged). Disk 169 Gi free, RAM 55% free. Cleaned one
leftover: the orphaned LanguageTool JVM on port 18739 (PID 2564, parented to
launchd since Nov 18) was killed; the active LT child on 8731 and the
LaunchAgent (PID 29971, `/health` ok/rules/ai true) were left running.

### Baseline — engine (frozen held-out v2, serialized, 0 upstream errors)

| Config           |     P |     R |    F1 | Clean false flags |      p50 / p95 | Upstream errors |
| ---------------- | ----: | ----: | ----: | ----------------: | -------------: | --------------: |
| Local rules      | 98.2% | 47.9% | 64.4% |              0.0% |       0 / 0 ms |               0 |
| Rules + local LT | 90.7% | 83.8% | 87.1% |              2.4% |     16 / 67 ms |               0 |
| Full (Haiku 5.5) | 91.3% | 98.3% | 94.7% |              3.6% | 2580 / 4029 ms |               0 |

Live HTTP `/check` on the LaunchAgent (fresh warm run): **P 92.0 / R 98.3 /
F1 95.0, clean flags 2.41%, p95 2.63 s, 0 HTTP errors** — identical to the
recorded 2026-11-19 21:20 run. Engine suite: **36 files / 310 tests PASS**,
build PASS. The STATUS-engine.md "latest" rows (P 90.6 / R 90.6 / F1 90.6)
predate the 2026-11-19 smarter-engine passes and are superseded: deterministic
recall rose from 17.9% to 47.9% and full recall from 85.5% to 98.3%.

### Baseline — UI

`pnpm check` **PASS** (77 files / 894 tests, typecheck + lint clean);
`pnpm format:check` PASS; `@quill/extension` (apps) build PASS; Mac webview
build PASS; `./verify-headless.sh` both smokes PASS (4 underlines / 1 overlay;
webview panels, no JS errors). Legacy `packages/extension`: typecheck PASS,
**22 files / 331 tests** PASS, build PASS; full Playwright mock suite
**246 passed / 11 skipped / 1 failed** — the single failure is the known
synonyms dblclick flake (E4 below; passes 3/3 in isolation).

### Known-open items carried into today (from the 2026-11-19 handoff)

1. Two frozen misses are AI-only classes by design (article before
   superlative; comma after "following") — need clause analysis for a
   deterministic treatment.
2. Autocorrect does not fire in Google Docs mode (Docs applies edits through
   its Find/paste machinery — the separate heavier path).
3. Snippets .txt import/export is a candidate, not built.
4. `/health` cold-start can report `ai:false` for ~10 s (self-heals) — P2.
5. Undo after Fix all is stepwise (exact, verified) — P2 by design.
6. Pre-existing LT passive-voice _style_ suggestion on "the children were
   bored by the long film" (style offer, not an error accusation).
7. Synonyms dblclick flake (menu-geometry) — watch for recurrence.
8. Owner-only (not attempted, per instructions): `/rewrite` fast-fallback
   contract wording sign-off, macOS Accessibility permission, logged-in-site
   checks, signing/notarization.

### Findings

Recorded during the STEP 0/1 baseline (each verified by direct repro):

**E1 — P1 (engine). Huge single-paragraph text fails /check and /check/fast
with HTTP 500.** Repro: `POST /check/fast` with `{"text": "This is a
sentence with some words. ".repeat(40000)}` (1.68 M chars, no blank lines →
one paragraph) → 500 in ~1.5 s. Root cause: `checkUncachedBatch` sends whole
paragraphs (and count-based joined batches) to LanguageTool, which is
configured with `maxTextLength=200000`; LT rejects with HTTP 400 and
`queryLanguageTool` throws (`LanguageTool returned HTTP 400`). A real student
pasting a huge blob with no blank lines loses all checking. Smaller huge texts
(200k chars) work; the 500 starts at the LT cap. Joined batches of many
paragraphs over the cap fail the same way. Fixed in engine `91e5b2b`: new
`src/utils/lt-chunk.ts` splits oversized paragraphs at sentence boundaries
into ≤100k-char requests (whitespace/hard-cut fallbacks), packs every request
under the cap, and maps matches back through exact unit spans with bounded
concurrency. Regression: 12 unit tests + two contract e2e tests against real
LT; the oversized-paragraph e2e fails with 500 on the previous code and
passes after (planted mistakes found in every chunk, exact offsets). Live
probe: the 1.7 M-char request now returns 200 in ~9–23 s cold (a 1.7 M-char
document is inherently LT-bound), and a warm recheck is ~0.6 s.

**E2 — P1 (engine robustness). LanguageTool JVM death under
giant-then-burst workloads; recovery was silent.** Repro (twice): after
back-to-back near-cap picky analyses (a 200k-char text and/or the chunked
1.7 M-char paste), continued load killed the LT JVM — the second time the
new exit logging caught the reason verbatim:
`LanguageTool exited (code=1) … java.lang.OutOfMemoryError: Java heap
space` at `-Xmx512m`. The engine's rules self-healed on the next check, but
during the dead window ~30 concurrent checks failed with 500s/timeouts
(25 logged `LanguageTool returned HTTP 500`). Fixes (engine `d0d2bd4`):
`-Xmx1024m`, request cap 190k → 100k so no single request is a near-cap
analysis, an 8-slot semaphore pacing every `/v2/check` to LT's own thread
pool, and one 250 ms backoff retry for transient 5xx (4xx never retried).
Verified live: the exact killing sequence now leaves the **same LT PID
healthy at +60/+120/+180 s**, and the product envelope after a giant
paste is small-check 17–47 ms, full `/check` 6.1 s. The storm's 500s are
gone; a synthetic 30-way burst fired _immediately after three giant
analyses_ still exceeds the probe's own 30–60 s client timeouts (LT is
briefly GC-slow, `rules:true` throughout, full recovery in minutes) —
recorded as stress-envelope behavior, not a product path (the extension
fires at most a few debounced checks per document).

**E3 — P2 (engine code health). Server errors are never logged.** The
handleRequest catch returned `{error}` but did not log; engine.log had zero
error lines while dozens of 500s streamed out. Also no log on LT child
exit. Fixed in `7eb08cd` (method + path + message only — bodies are user
text and never logged) plus the LT-exit line with a bounded stderr tail in
`f68d3a4`, which is what captured E2's OOM proof.

**E4 — P2 (extension). Synonyms double-click flake under load — root
caused and fixed.** Full-suite run: `inline.spec.ts:644 › inflects
replacements … and skips unknown words` failed (dblclick "zorblat" →
`.q-syn` count 1, expected 0; 14 × "resolved to 1 element"). Isolated
re-runs: 3/3 pass. Root cause: `maybeShow` sliced the clicked word from
`session.adapter.text` — the content script's **cached model** — using
offsets from the **live** selection. A programmatic value change (fill,
page scripts) fires no input event, so the model lags one task behind the
DOM; the stale slice at the new offsets happened to be a thesaurus word
("thought") and a bogus menu opened. A new deterministic e2e reproduces
the exact flake signature on the old code. Fix: re-read the model
(`adapter.read()`) before slicing, and close any open menu the moment a
new dblclick lands. Verified: the regression test fails pre-fix, passes
post-fix; `inline.spec.ts` 29/29.

**E5 — P2 (engine, resolved as design). Unknown language / malformed
goals are rejected with a clear 400** rather than silently defaulted —
verified intentional strict validation, not a bug.

**E6 — P2 (extension test harness, fixed in `40b73f7`).** The two
voice.spec e2e tests that assert the rewrite/reply _wire instruction_
read the mock engine's `/__mock/requests` recording but lacked the
`test.skip(engine.real)` guard every other mock-only spec carries, so the
first full real-engine run crashed them with `TypeError: reqs.filter is
not a function` (they shipped 2026-11-19 with only the mock suite
exercised). The two wire-assertions now skip in real mode exactly like the
other mock-only specs (mock coverage unchanged — 3/3 still pass there,
and the live voice flows were verified directly against the running
engine in the prior session), while the third voice test (the Academic
preset snapping voice + goals, pure UI) keeps running in both modes —
verified passing against the live engine.

**E7 — environmental, verified not a code defect (2026-11-20).** The
second full real-engine Playwright run hung two gdocs specs for their
90 s budgets ("falls back to Edit > Find and replace…", "typing in the
document triggers a re-read…") and took 18.6 min overall. Both tests
pass in isolation immediately after (2.3–4.6 s) and the third full run —
with the same engine build — passed **194/0 in 4.4 min**. The window
matches the documented CLIProxyAPI degradation class (the prior session
already recorded /check AI recall variance): under a full-suite burst
every AI-bearing check waits out its 12 s budget before falling back.
Engine-side logging is now timestamped (engine `1d70e98`) so any
recurrence can be attributed to the minute. No product change made; the
extension's calm-degraded-path behavior for slow engines is e2e-covered.

### Final gate and sweep (2026-11-20, after all fixes)

The full gate ran twice back to back, identical green both times:
engine **37 files / 321 tests** + build; main `pnpm check` **77 files /
894 tests**; `format:check`; apps/extension + Mac webview builds; both
headless smokes; legacy packages/extension typecheck + **22 files / 334
tests** + build + full Playwright mock **248 passed / 11 skipped /
0 failed**. The real-engine Playwright suite: **194 passed / 0 failed**
(4.4 min). Frozen held-out v2, final confirmation run: **rules
98.2/47.9/64.4 (clean 0%), rules-lt 90.7/83.8/87.1 (clean 2.4%), full
P 92.0 / R 98.3 / F1 95.0 (clean 2.4%), 0 upstream errors** — the best
recorded close; deterministic configs byte-identical across all four
runs of the day; versus the morning baseline the full pipeline has
precision up (91.3→92.0) and clean false flags down (3.6→2.4%) at
unchanged recall, so accuracy did not drop and every engine change is
kept. The 30-minute soak (1,180 checks) showed no engine memory growth
(92→72 MB) and LT releasing its giant-text heap (804→166 MB), zero
errors. The quick Step-1 re-pass probe afterwards found nothing new: the
60-request concurrency storm completed with zero failures, the 1.7 M-char
paste returned 200 in 2.4 s warm, and `/health` stayed ok/rules/ai true
throughout.

**Shipped while the soak ran — the snippets .txt import/export candidate
(extension `a726dae`).** The last session's handoff listed this as the
remaining backlog candidate; it closes today. Format, verification and
tests are described in the commit; the dictionary's import/export remains
the pattern. This also empties the actionable backlog list — what remains
open is recorded below with reasons.

**Open items after this pass (none is a P0/P1/P2 product bug):**

1. The two frozen misses that are AI-only classes by design (article
   before superlative; comma after "following") — recorded, need clause
   analysis for a deterministic treatment; the prior session's prompt
   experiment was reverted on evidence and must not be retried blind.
2. Autocorrect does not fire in Google Docs mode — the Find/paste
   machinery is the separate heavier path; documented limitation.
3. Undo after Fix all is stepwise — by design (native undo granularity;
   a batch would risk caret/selection semantics).
4. The synthetic 30-way burst immediately after three giant analyses can
   exceed client timeouts while LT is briefly GC-slow (rules:true
   throughout, full recovery in minutes) — stress-envelope, not a
   product path.
5. Owner-only: `/rewrite` fast-fallback contract wording sign-off,
   macOS Accessibility permission, logged-in-site checks,
   signing/notarization.

The former sixth open item — the `/health` cold-start `ai:false` flicker
— was fixed the same day after the double gate: see **E8** below.

**Verified intentional (not bugs).** The passive-voice flag on "The
children were bored by the long film." is a clarity _style offer_ on
genuinely passive prose ("consider rephrasing … active voice") — the
product working as designed; the frozen clean false-flag metric is
unaffected. Strict 400s as in E5.

**E8 — P2 (engine, fixed after the double gate).** The cold-start
`/health` `ai:false` flicker (~10 s, previously left open as "honest
semantics") is fixed honestly: new `src/ai/warmup.ts` runs the proxy's
first slow probe in the background at boot (5 s budget, ≤12 attempts,
skipped when no key is configured), so the path is open before the first
client health call. `/health` still measures truthfully on every call —
nothing is cached or faked. Verified live after a LaunchAgent kickstart:
the first health response is now `ok/rules/ai` all true (log: "Model
proxy warm after 1 probe(s)"), and 5 unit tests pin the skip/retry/bound
behavior. Engine suite with the fix: **38 files / 326 tests**.
