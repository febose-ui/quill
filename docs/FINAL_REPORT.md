# Quill v2 — Final report

Current sources: UI/extension/Mac app in `/Users/ops/quill` on `main`; engine
in `/Users/ops/quill-engine` on `engine`, imported only through `git merge engine`.
The latest continuation is in §12 below. Earlier sections describe historical
branches, checks and product stages; their scope statements are not current.

## 1. What's built

**Core (offline, rule-based TypeScript)**

- `packages/core/spell` — Hunspell checking via `nspell`, `en-GB`/`en-US`
  dictionaries bundled as `?raw` strings (no `node:fs`, no fetch), personal
  dictionary support, suggestions.
- `packages/core/grammar/engine` — deterministic rule orchestration with
  de-duping, overlap resolution and stable sorting.
- `packages/core/grammar/rules` — 31 grammar/style/punctuation/capitalisation
  rules, each with positive and negative tests.
- `packages/core/readability` — sentence/word/syllable statistics, Flesch
  Reading Ease and Flesch–Kincaid grade, hard-sentence issues.
- `packages/core/cache` — debounced, cached, incremental checker (a
  cross-boundary issue-dropping bug found in review was fixed with a regression
  test).
- `packages/core/facade` and `packages/core/engine` — injectable facade plus the
  real assembly of spell + rules + readability into one `checkText` API.
- `packages/core/ai/Provider.ts` — the **only** AI seam (see §4).

**Chrome extension (Manifest V3)**

- `apps/extension/content` — observes textareas, contenteditable and Gmail
  compose; requests local checks; paints non-mutating underline overlays; mounts
  suggestion cards with Accept/Ignore/Add-to-dictionary.
- `apps/extension/cards`, `popup`, `gmail`, `gdocs` — suggestion-card UI,
  popup/options and personal dictionary, Gmail compose detection/observer, and
  a Google Docs research prototype with `docs/DECISIONS.md`.
- `apps/extension/background` + `scripts/build.mjs` — local `chrome.runtime`
  message controller and a fully offline esbuild build into `dist/`.

**macOS app**

- `apps/mac/shell` — Tauri v1 menu-bar scaffold, tray icon and
  `Cmd+Shift+.` shortcut registered in Rust (compiles with `cargo check`).
- `apps/mac/selection` — Swift Accessibility helper over newline-delimited JSON
  on stdin/stdout; `swiftc -typecheck`, a full build and an NDJSON smoke test
  were performed by its author.
- `apps/mac/ui` + `apps/mac/integration` — results panel, panel adapter and an
  injectable shortcut → selection → check → UI → replacement flow.

**Docs/site** — landing/install/privacy pages, README, MIT `LICENSE`, spec and
task board, independent reviews, integration audit, third-party notices and a
compliance guardrail.

## 2. Test and verification results

- **`pnpm check` (typecheck + ESLint + Vitest): PASS** — 66 test files, **741
  tests** at the time this report was first written; after the five-lane pass
  and the `engine` merge the verified merged tree runs **68 test files / 770
  tests** (see §7). `pnpm format:check`, `cargo check --offline`, `cargo test --offline`
  (7 Rust tests) and both offline builds are also clean. This includes the no-network/no-AI guardrail (`packages/core/audit`),
  the MV3 manifest audit, site accessibility checks, and a large-document
  performance smoke test.
- **Targeted end-to-end suite: 30/30 pass** across the real engine, background
  checker, textarea and Gmail-style fixtures, real-rule card/message flow, and
  the Mac flow fakes.
- **Extension build: PASS.** `apps/extension/dist/manifest.json` loads
  `content/entry.js` (auto-start) and `background/index.js`; Hunspell data is
  inlined; the shipped JS contains no `fetch`, XHR, WebSocket, axios or remote
  URL, and the card UI is bundled into the content script.
- **Mac shell: `cargo check` PASS** after fixing the Tauri config location and
  the `GlobalShortcutManager` import. Swift helper build/smoke test reported
  passing by its agent.
- **Reviews:** Q10 (spec) and Q18 (core algorithms) reports are in
  `docs/REVIEW.md` and `docs/REVIEW-core.md`; Q18's blocker was fixed.

No merged diff touched another agent's folder, contained a secret, or introduced
an AI model, LLM SDK, LanguageTool, server or network call.

## 3. Remaining limits (all previously fixable ones are now fixed)

1. **Live-account / GUI checks were not driven here.** Loading the unpacked
   extension into your Chrome profile, logging into real Gmail/Docs, and
   pressing the system-wide Mac shortcut require your machine and accounts.
   Wave 3 wired those paths in code and covers them with build verification,
   happy-dom end-to-end tests and fake-based Mac flow tests.
2. **Google Docs cannot show inline squiggles** because it paints text on a
   canvas. The shipped integration reads the text and presents issues in a side
   panel; applying a fix falls back to copying the replacement to the clipboard
   with a "copy and paste yourself" hint.
3. **macOS Accessibility permission** must be granted to Quill in System
   Settings for the global "check selection" shortcut to read text; the helper
   reports a clean `accessibility_not_authorized` error until then.
4. **Heuristic trade-offs (by design, no AI/dictionary lookup):** tone labels
   are word-list heuristics; the syllable counter intentionally counts `uses`
   as one syllable (per the core review) and cannot distinguish every `-es`
   ending without a dictionary.
5. Legacy v1 artifacts (`packages/engine`, `packages/extension`,
   `docs/CONTRACT.md`) remain on `main`/`engine` by your explicit choice; they
   are outside this workspace and outside the compliance scan.
6. The `opencode/hy4-flash-free` model hit its free limit at first launch; all
   agents were relaunched on `opencode-go/hy4-flash-free` with your approval.

## 4. Exactly where and how to plug in an AI model

The only seam is **[packages/core/ai/Provider.ts](/Users/ops/quill/packages/core/ai/Provider.ts)**:

```ts
export interface Provider {
  rewrite(text: string, style: string): Promise<string>;
  tone(text: string): Promise<string>;
}
export class NullProvider implements Provider {
  async rewrite(_text: string, _style: string): Promise<string> {
    return 'AI not connected';
  }
  async tone(_text: string): Promise<string> {
    return 'AI not connected';
  }
}
```

Steps to add a real model later:

1. Implement `class MyProvider implements Provider` (with `rewrite` and `tone`)
   in `packages/core/ai/`, e.g. a local on-device model wrapper. **Do not add a
   network call** — the product contract is local-only; a remote API would
   violate SPEC §2.
2. Export it from `packages/core/ai/Provider.ts` (the `./ai` subpath already
   points there) and add a small `createProvider(settings)` factory that returns
   `NullProvider` until your model is configured, or your provider afterwards.
3. Replace the static placeholder in the UI where "AI not connected" currently
   appears: the cards' rewrite area
   (`apps/extension/cards/renderSuggestionCard.ts` exports `AI_NOT_CONNECTED`),
   the popup (`apps/extension/popup/ui.ts`), the Mac results panel
   (`apps/mac/ui/src/ResultsPanel.ts`), the Mac insights panel
   (`apps/mac/insights/src/InsightsPanel.ts`), the side panel rewrite area
   (`apps/extension/sidepanel/ui.ts`) and the Docs panel strings
   (`apps/extension/gdocs/selectors.ts`). For the real rewrite card, mount
   `renderRewriteCard` from `apps/extension/rewrite` in the side panel's rewrite
   area and inject your provider there. Call `provider.rewrite(text, style)` /
   `provider.tone(text)` and show the result.
4. Keep the rule-based engine untouched: spelling, grammar, style and
   readability must continue to work when no provider is configured. Add a
   "connected / not connected" status to `Settings` only if you want the UI to
   switch automatically; today the status is the literal placeholder string.

Until steps 1–3 are done, `NullProvider` is the only implementation and every
AI surface deliberately reads **"AI not connected"**.

## 5. Wave 2 — offline Grammarly-style premium features

Added after the initial build, still **100% local, rule-based and AI-free**:

- **Performance scores** (`packages/core/scoring`) — explainable 0–100 Clarity,
  Engagement, Delivery and Overall from issue density, sentence variety and word
  choice.
- **14 advanced clarity/style rules** (`packages/core/grammar/advanced`) —
  wordiness, redundant phrases, sentence-length variety, weak verbs,
  vocabulary repetition, UK/US spelling consistency, vague nouns, noun clusters
  and more.
- **Rule-based tone detection** (`packages/core/tone`) — local word-list and
  punctuation heuristics label text formal / friendly / confident / hesitant /
  neutral; no model is involved.
- **Writing analytics** (`packages/core/analytics`) — word/character/sentence/
  paragraph counts, reading time, daily goal progress, a local word log, weekly
  stats and streaks.
- **Genre & audience goals** (`packages/core/goals`) — formality, audience,
  domain, intent and tone settings that deterministically filter or down-rank
  issues and produce a single adherence score.
- **Insights aggregation** (`packages/core/insights`) — combines scores, tone,
  stats, category counts and canonical goal adherence into one serializable
  payload.
- **Grammarly-like side panel** (`apps/extension/sidepanel`) — four score dials,
  category filters, issue cards, tone, goal selectors, analytics and an
  "AI not connected" rewrite area. Its Accept now sends `APPLY_REPLACEMENT`,
  which the background forwards to the active tab and the content script applies
  safely to textareas and contenteditable fields.
- **Full-sentence rewrite card** (`apps/extension/rewrite`) — calls the
  `Provider` seam and shows "AI not connected" until you supply your model.
- **Mac insights panel** (`apps/mac/insights`) — the same scores/tone/analytics
  for the macOS app.
- **Background wiring** (`apps/extension/background`, `apps/extension/engine`) —
  handles `GET_GOALS`, `SET_GOALS`, `INSIGHTS_REQUEST` and `APPLY_REPLACEMENT`
  using the real modules; the MV3 build emits the side panel into `dist/`.

New local-only contract additions live in `packages/core/src/types.ts` and
`apps/extension/shared/messages.ts`. The rebuilt `dist/` contains no network
calls, and the compliance guardrail still passes.

**Wave 2 limits were removed in Wave 3** (see below): analytics now persist in
`chrome.storage.local`, the side panel mirrors the active editor automatically,
Gmail and Docs are mounted, and the Mac app hosts both panels.

## 6. Wave 3 — removal of the remaining product limits

- **Persisted analytics** (`packages/core/analytics`,
  `apps/extension/background`): the word log is rehydrated from
  `chrome.storage.local` on startup and saved after real checks; `GET_ANALYTICS`
  and `INSIGHTS_RESULT.analytics` feed the side panel's weekly words, streak and
  today count.
- **Live editor mirroring**: the content script emits `EDITOR_TEXT`; the
  background forwards it locally; the side panel debounces it, runs real checks
  and insights from the active editor and re-renders automatically (no message
  loop, manual textbox still available).
- **Gmail**: `observeGmailCompose` is mounted from the content entry and its
  editors are registered with the generic controller — underlines and cards
  work in Gmail compose.
- **Google Docs**: `mountGdocsIntegration` is mounted from the content entry on
  Docs pages; it reads canvas text, shows an issue panel, and applies fixes with
  a local clipboard-copy fallback. Inline squiggles remain impossible on canvas.
- **Mac app**: the Tauri hidden window now hosts both the results panel and the
  insights panel over local IPC; the Rust duplicate engine was removed, so all
  checking runs in the single TypeScript engine in the webview. The Rust side
  only reads the system selection via the Swift helper.
- **Issue navigation**: suggestion cards show "n of N" with previous/next
  controls over every issue in the current result.
- **Readability**: silent-`e` roots with suffixes are counted correctly, with
  pronounced `-es` endings preserved.

The only remaining limits are those that require your machine or accounts (real
Chrome/Gmail/Docs session, macOS Accessibility permission) plus the inherent
canvas and heuristic trade-offs listed in §3.

## 7. Bug sweep — all findings fixed

Eight independent read-only reviewers audited every subsystem. Their reports
are `docs/BUGS-*.md` (core algorithms, core infrastructure, background,
extension UI, adapters, Mac, integration/build, privacy/folder rules).

Total: **44 findings** (1 blocker, 16 major, 27 minor). Every one was triaged,
fixed with a regression test where reproducible, or recorded as an intentional
trade-off. Highlights:

- **Blocker:** the Mac global shortcut was never wired in the webview — now the
  Tauri listen bridge fires `checkSelection()` and renders both panels.
- **Major:** spell suggestion OOM on long words (guarded at 64 chars); analytics
  word-count inflation (delta/dedupe recording in both extension and Mac);
  `APPLY_REPLACEMENT` routed to the wrong tab (now uses the sender's tab);
  rejected message handlers left senders hanging (always answered); overlay
  underlines detached on resize/scroll (re-measured); stale side-panel results
  (request/text correlation); request collisions caused empty results that
  erased underlines (per-request pending map); stale/duplicate cached issues
  (revalidated against fresh checks); Gmail over-broad detection and stale
  compose editors; Docs clipboard text corruption; Swift/Rust permission-error
  protocol mismatch and inert Mac panel actions.
- **Privacy/folder rules:** no network calls, telemetry, AI/SDK imports outside
  the single seam, secrets, remote assets or folder-rule violations were found.
  The compliance guardrail was broadened to cover `.mjs`, HTML, CSS, Swift,
  Rust and shell sources plus computed network access, and the site's docs link
  is now local.

All 48 findings now have a merged fix or a documented, deliberate resolution;
the full suite, both builds and the Rust checks are green.

## 7. LANE 5 — integration + Mac verification (2026-11-17)

Verified the merged tree `wt/integration-mac` (`quill-v2` @ `4600fca`, containing
`git merge engine` = `53c8841`). Every build/typecheck/test/cargo command was
serialized through `.wt/heavy.sh`. Full detail: `docs/extension/INTEGRATION.md`.

| Check                                                                                | Result                                                                                         |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `pnpm check` (typecheck + ESLint + Vitest)                                           | **PASS — 68 files / 770 tests, 0 failed**                                                      |
| `pnpm format:check`                                                                  | PASS                                                                                           |
| `pnpm --filter @quill/extension build`                                               | PASS — `host_permissions: []`, no network tokens in `dist/**/*.js`                             |
| `node apps/mac/webview/build.mjs`                                                    | PASS — `apps/mac/webview/dist` (webview.js + html + css)                                       |
| `cargo check --offline` / `cargo test --offline` / `cargo build --release --offline` | PASS — 7 Rust tests                                                                            |
| `swiftc -typecheck` + Swift helper build/NDJSON smoke                                | PASS — error replies correct                                                                   |
| Compliance guardrail (`packages/core/audit/compliance.test.ts`)                      | PASS — 6 tests                                                                                 |
| Headless e2e smoke: extension                                                        | **PASS** — built MV3 loaded in headless Brave over CDP, 4 underlines painted, worker activated |
| Headless smoke: webview bundle                                                       | **PASS** — results + insights panels rendered, "AI not connected", no JS errors                |

**Headless tooling note.** No Playwright/Puppeteer is installed and installing
them would need the network, so the smoke test drove real headless Brave 157 via
the Chrome DevTools Protocol using Node's built-in globals against a loopback
page; this is a genuine browser e2e check, not a happy-dom simulation. It is
reproducible with `./verify-headless.sh`.

**Mac app state.** Built (webview bundle + debug/release Rust shell + Swift
helper), **not installed and not launched**: no `Quill.app` exists and none was
requested, and launching the menu-bar app plus exercising `Cmd+Shift+.` needs the
owner's GUI session and Accessibility permission. The shortcut registration,
results/insights panels, and the `accessibility_not_authorized` permissions flow
are all present in source and covered by tests + the headless webview smoke.

**Owner section (does not block the merge).** (1) Grant Accessibility permission
and press `Cmd+Shift+.` on a real Mac; (2) load `apps/extension/dist` in a
logged-in Chrome/Brave for Gmail / Google Docs spot checks; (3) App Store /
Developer ID signing for a distributed `.app`; (4) re-run the engine eval when
CLIProxyAPI is stable.

**Integration risks.** Worktree-only gitignored `node_modules` symlinks were
needed to resolve `preact`/`nspell` here (main checkout has real pnpm installs —
run `pnpm install --offline` after the merge); the compliance guardrail scans
dev-only tools under `apps/mac/**`, so the committed smoke scripts obtain their
loopback CDP globals via a documented dynamic lookup to avoid false positives.

## 8. Final five-lane integration (2026-11-17)

All five lanes completed and were integrated into `quill-v2` (engine via
`git merge engine`, merge commit `7962d11`). Commits: engine accuracy
`8a8c718` (eval 204 → 274 items, offline-rule P/R/F1 93.6/65.4/77.0 →
100/100/100 — **SIMULATED**, see `docs/engine/EVALS.md`), engine speed
`bb37fb8` (10k cold 205.7 → 128.7 ms, paragraph edit 17.2 → 14.3 ms,
first-underline target < 150 ms met; `docs/engine/PERF.md`), extension UI
`38b793b` (keyboard, ignore-everywhere, undo, dark mode, 10 screenshots),
site adapters `eb28566` (8 defects, 16-before/22-after e2e tests), integration
`0b44628` (full gate, headless Brave smoke). Lead added `UNDO_REPLACEMENT`
and persisted rule-wide suppression (`84f97b5`).

Final gate on the merged tree: `pnpm check` 74 files / 820 tests PASS,
`pnpm format:check` PASS, extension + webview builds PASS, `cargo check` /
`cargo test` (7) PASS, privacy/compliance guardrail (6) PASS, engine build +
81 tests PASS, and both headless smoke tests PASS (4 underlines / 1 overlay
in the extension; both Mac panels render with the AI-not-connected slot and
no JS errors).

**Owner:** (1) re-run the full AI+LanguageTool eval when the proxy and LT are
stable and a longer serial slot is available — the 100% figures above are a
deterministic local-rule comparison, not a real-world accuracy guarantee;
(2) grant macOS Accessibility permission and launch the built Mac app after
backing up any installed copy; (3) spot-check logged-in Gmail / Docs / Notion /
Outlook; (4) sign the `.app` for distribution; (5) add an engine-scoped vitest
config to the root test command.

**Held-out accuracy check (engine `4532847`).** A 36-item corpus that was not
used to write the rules exposed a gap behind the 100% headline: local-rule
recall was 80% on fresh mistake sentences. General spelling fixes (inflected
`intrest`/`beleive` families, `loos(e|ing)` after be-verbs) raised it to **95%,
with precision and clean-prose pass still 100%**. One miss (`Your using`) is
deliberately documented as open because a broad rule would create false
positives. See [EVALS.md](EVALS.md) and `packages/engine/tests/heldout.test.ts`.

## 9. Frozen held-out v2 — the accuracy number to quote (2026-11-17)

Engine `5c9dba3`, merged into `main` as `3fea3de`. A **fresh, independently
authored, frozen 200-item set** (120 exactly-labelled mistakes across 11
categories, 80 clean near-misses, exact offsets, hash/version freeze test)
replaces all earlier corpus-matched figures.

| Config                        | Precision |    Recall |        F1 | Clean false flags | Offset validity |      p50 / p95 |
| ----------------------------- | --------: | --------: | --------: | ----------------: | --------------: | -------------: |
| Local rules                   |     91.7% |      9.4% |     17.1% |              0.0% |            100% |       0 / 0 ms |
| Rules + local LanguageTool    |     84.8% |     57.3% |     68.4% |              4.8% |            100% |      4 / 12 ms |
| **Full pipeline (Haiku 5.5)** | **87.6%** | **84.6%** | **86.1%** |              6.0% |            100% | 2673 / 4542 ms |

Quote the full-pipeline row: **~85% of real labelled mistakes caught, ~88%
of suggestions correct, ~6% of clean near-miss sentences falsely flagged,
offsets always valid.** The earlier 100% figures were measured on the corpus
used to write the rules and must not be quoted as real-world accuracy.

Weak categories: run-on fragments (R44%), capitalization (R70%), clarity /
wordiness (R67%), spelling (R75%). A tuning-set-only wordiness fix was
**rejected and fully reverted** because it increased clean false flags from
0→1.2% (rules) and 4.8→7.2% (full); precision beats recall. Model routing:
fast path `claude-haiku-5-5`; Opus 5.5 unused (no hard-rewrite path in this
eval); Grok 4.20 never used. No keys printed or committed. Latency measured on
a loaded host; re-run for tighter numbers. Full tables and JSON history are in
[EVALS.md](EVALS.md) and `docs/engine/evals-history/`.

**Owner:** decide whether a 6% clean false-flag rate is acceptable for
release; optionally re-run the eval on a quieter machine. Nothing else blocks
the quoted number.

## 10. AI-written signal + further accuracy (2026-11-17)

**AI-written signal (ships locally).** A deterministic, explainable detector
lives in `packages/core/ai-detection/` (shipped extension + Mac) with an
equivalent local module in the engine (`packages/engine/src/ai-detection/`).
It reports a low / medium / high label, a clamped 0–1 likelihood, and the
named observations behind it (sentence uniformity, lexical repetition,
formulaic connectives, hedging versus contractions, personal wording and
slang). It always displays the exact disclaimer
"Heuristic only — not proof of AI authorship." In the engine it is an
additive optional `aiWriting` field on `/check` and `/check/fast`; in the
extension it appears in the side panel's "AI-written signal" section.
**It cannot determine authorship** — humans can write formulaically, models
can be prompted to write casually, and short text is deliberately neutral.

**Further accuracy (engine `d2afebe`).** Using only fresh tuning-set items
(zero exact overlap with the held-out set), 12 narrow rules were kept: exact
misspellings, closed-list proper-noun capitalization, and one narrow
comma-splice. Frozen v2 results:

| Config           | P before → after | R before → after | F1 before → after | Clean flags |
| ---------------- | ---------------: | ---------------: | ----------------: | ----------: |
| Rules            | 91.7 → **95.2%** |  9.4 → **17.1%** |  17.1 → **29.0%** |  0 → **0%** |
| Rules+LT         |            84.8% |            57.3% |             68.4% |        4.8% |
| Full (Haiku 5.5) | 87.6 → **88.3%** |     84.6 → 83.8% |      86.1 → 86.0% |  6 → **6%** |

Spelling 75 → 100%, capitalization 70 → 80%, articles 80 → 90%. The 0.8 pp
recall dip is one item moving between nondeterministic AI/LT merge variants;
precision and clean-flag rate improved or held, so the fix stays. A previous
broad wordiness fix was rejected for raising clean flags (see §9). Weakest
remaining category: run-on fragments (R44%). Gate: engine 19 files / 158
tests, UI 76 files / 856 tests, both builds and both headless smoke tests
PASS.See `docs/engine/AI_DETECTION.md` and the tuning README.

**Best honest result (engine `41e5558`, merged `0b54df8`).** Four more tense
rules from a fresh tuning set took the frozen v2 full pipeline to
**P 88.5% / R 85.5% / F1 87.0% / 4.8% clean flags** (up from 88.3/83.8/86.0/6.0
— better on every axis). Spelling, agreement, apostrophes and homophones are
at 100% recall; run-on fragments improved 44→56%. A **100% accuracy claim
would not be honest**: the AI path is nondeterministic, language is open-ended,
and the held-out set is deliberately hard. The number to quote remains the
full-pipeline row above, not any single lucky run. Engine build + 160 tests
and UI 856 tests pass.

## 11. "Make it sound human" (2026-11-17)

Quill can now read the active document and rewrite it to sound less like the
formulaic pattern the AI-written detector flags. `@quill/core/humanize`
(`humanizeText`) is deterministic and local: it replaces formal connectives
with plainer ones, removes stock hedges at clause boundaries, uses
contractions, and shortens filler phrases. It returns the rewritten text, a
per-family change report, and the exact disclaimer
"Rule-based rewrite — it cannot guarantee how a reader or detector will judge
the text."

The side panel has a **Make it sound human** button. It shows the change count,
a preview and the disclaimer; applying sends a new additive `REPLACE_DOCUMENT`
message. The background forwards it, and the content script applies it only
when the editor text still matches the expected snapshot, via the same safe
edit path used for single fixes (native undo and caret preserved). An **Undo**
action sends the inverse. No model, SDK, network or telemetry.

A formulaic paragraph that scored **high (0.73)** on the local AI-written
detector scored **low (0.23)** after the rewrite. This demonstrates surface
pattern reduction only — it is not a claim about fooling a detector or about
authorship. Limits: English-only, protected code/URL/quoted spans, exact table
spellings, and no sentence-splicing (rhythm is intentionally left alone).
Gate: `pnpm check` 77 files / 891 tests, format, both builds and both headless
smoke tests PASS.

## 12. Serial continuation — 2026-11-17

Engine commit **`5158845`**, imported only with `git merge engine` as
**`4c602d4`**. UI routing and student-flow verification: **`5ad988c`**.
The one merge conflict was documentation-only; both recorded status histories
were preserved. No subagents, pushes, protected home configuration changes,
or owner-only actions were used.

Fresh frozen-v2 baseline → accepted final suggestion algorithm:

| Config   | Before P/R/F1 (%) | After P/R/F1 (%) | Clean flags before → after | Pipeline p95 before → after |
| -------- | ----------------: | ---------------: | -------------------------: | --------------------------: |
| rules    |    95.2/17.1/29.0 |   95.2/17.1/29.0 |                 0.0 → 0.0% |                  <1 → <1 ms |
| rules-lt |    84.8/57.3/68.4 |   87.0/57.3/69.1 |                 4.8 → 2.4% |                  36 → 14 ms |
| full     |    88.6/86.3/87.4 |   90.3/87.2/88.7 |                 6.0 → 3.6% |              4989 → 4117 ms |

Every quoted config has **zero exhausted requests**. Both pinned full-model
runs also have **zero upstream failed attempts and zero retries**; all offsets
are valid. The actual frozen denominator is 117 labelled mistakes / 83 clean
items. The data and its freeze hash are unchanged; new tuning/frozen exact
text overlaps: zero. Run-on/fragment recall remains **5/9 (55.6%)**; no held-out
gain is claimed in that category. Model runs vary; these are measured results,
not a promise of universal accuracy.

**Real `/check` gate:** after fixing the long-run LT stall, all **200/200 HTTP
requests** completed, **P90.6/R90.6/F1 90.6**, **2.4% clean flags**, **3322 ms
p95**, **zero HTTP errors**. `/health` still had ok/rules/ai true after the
workload. This passes the four-second HTTP target. The component row above
(Haiku only, 4117 ms) differs from HTTP's existing configured fast route and
default goals; do not swap their latency or accuracy numbers. HTTP responses
do not expose model fallback use; upstream errors are accounted by the pinned
benchmark, separately from HTTP errors.

**Hard negatives:** final combined rules+LT+Haiku result **43/44 clean (97.7%)**,
one false flag, zero upstream errors/retries. The fresh raw-LT diagnostic was
36/44 clean but bypassed production's existing allowlist, so it is not a pure
production before/after result. The old 89.9% headline is historical. The
≥95% target passes on the final combined run.

Changes and evidence:

- Conservative copular comma-splice rule plus independently authored boundary
  examples; original precision prompt retained, tone computed locally.
- Shared production/eval LT precision policy protects code/URLs, respects
  established technical terms and slang, and drops optional punctuation advice.
- Eval retries now count failures honestly; unavailable LT fails its config.
- Real HTTP validation exposed LT freezing after many requests. A thread dump
  proved its logger was blocked on an unread stdout pipe. Both launch paths
  now drain stdout; stderr remains bounded. A real 8 MiB noisy-child test
  prevents recurrence. Health-response bodies are also drained; 24 repeated
  large-body probes test each 16-connection pool.
- Headless UI found extension-page edits routed back to the panel tab.
  Replacement, accept and Undo now target the mirrored editor; three tests
  cover these routes. The real browser verifies the resulting edit and exact
  Undo, not merely the outgoing message.

Final checks: engine **25 files / 191 tests PASS**, TypeScript build PASS;
main `pnpm check` **77 files / 894 tests PASS**; extension and Mac webview
builds PASS; both headless smoke tests PASS. The student flow uses a local
longer essay, email and tweet: underlines, accept/dismiss, AI-written signal
with disclaimer, Make it sound human and exact Undo. Both Mac panels render
without JavaScript errors. Browser profiles are workspace-local and removed
after browser exit. `pnpm format:check`: PASS.

**Scope:** `pnpm --filter @quill/extension build` and the new browser smoke
exercise `apps/extension`, whose runtime checks use the offline core. The Mac
webview also uses that core. The older `packages/extension` HTTP client keeps
`/check/fast` for underlines; it is outside the current pnpm workspace. Engine
HTTP evaluation is separate from the current UI smoke. No transport migration
is claimed, and neither fast underline path was changed.

**Owner only, not attempted:** `/rewrite` fast-fallback contract wording
sign-off (`docs/engine/REQUESTS.md`), Mac Accessibility permission, logged-in
Google Docs/Gmail/etc. checks, signing/notarization.

Detailed methodology and every retained intermediate result:
`docs/engine/CONTINUATION.md` and `docs/engine/evals-history/continuation-*.json`.

## 13. 2026-11-18 — student-flow bug hunt, tense fix, four improvements

Engine commits `938e4b8`, `a7ecbce`, `35a009c`, `760e6b7`, `3843b55`;
merged into main as `67160e2`; UI-side work in `7f8f2dd`.

**Baseline → final, frozen held-out v2, all three configs (0 upstream
errors in every quoted run):**

| Config               |  Before P/R/F1 (%) |   After P/R/F1 (%) | Clean flags before → after |
| -------------------- | -----------------: | -----------------: | -------------------------: |
| rules                |     95.2/17.1/29.0 |     95.5/17.9/30.2 |                 0.0 → 0.0% |
| rules-lt             |     87.0/57.3/69.1 |     87.2/58.1/69.7 |                 2.4 → 2.4% |
| **full (Haiku 5.5)** | **89.4/86.3/87.8** | **90.9/85.5/88.1** |             **4.8 → 2.4%** |

Full-pipeline runs after the changes ranged P 90.1–91.1 / R 85.5–87.2 /
F1 87.7–89.1 / clean 2.4–3.6% — precision consistently at-or-above baseline,
clean flags consistently halved, recall within the documented ±1-point model
noise. The final gate's component `/check` p95 was 4253 ms (model-bound).
The number to quote is still the full-pipeline row, with its noise band.

**Bugs.** One P1 found by real student use and fixed: the AI path flagged
valid bare-present sentences ("I receive the letter." → "received") with no
time evidence, so a student's Fix-all loop re-flagged the corrected text
(engine `938e4b8`, prompt boundary + tuning set; frozen v2 kept: precision
and clean flags both improved). P2 observations recorded open: undo after
Fix all is stepwise (verified exact, spec added); `/health` can report
`ai:false` for ~10 s after a cold start (self-heals); "essay mode" does not
exist as a feature. No P0s. Test-coverage gaps closed: `callEngine`
timeout/offline/abort branches (6 unit tests) and the mock engine gained a
`fastDelayMs` knob for degraded-path e2e.

**Improvements (all verified in a real browser against the live engine).**
Citation and quote guard (never correct quoted material, reference lists or
mentioned-as-word tokens — all three suggestion layers, `a7ecbce`);
run-on/fragment recall rules (deterministic held-out run-on 1/9 → 2/9,
`35a009c`); explain popovers with labelled **Why** + **Example** rows
(engine `760e6b7` + UI); text stats with **Avg. sentence** and **Reading
level**; Tab-to-next-flag keyboard flow (Tab next, Enter accept, Esc
dismiss). Not attempted, with reasons: casual/slang nitpick work (hard
negatives already 97.7% ≥ 95% target) and /check p95 < 4 s (model-bound;
the cheap lever was previously rejected for recall loss).

**Student-flow verification.** New `packages/extension/test/e2e/
student-flow.spec.ts` (11 tests, mock + real): 5,000-word essay (full
`/check` 4.0 s / 91 suggestions on 5,057 words), large paste, fast typing
mid-check (value stays exact), undo/redo after accepting, tab switching
mid-check, engine away mid-session (calm offline, recovery without reload),
degraded fast path (full check still delivers underlines), narrow side
panel both themes, personal dictionary, emoji/CJK, Fix-all exact undo,
keyboard flow, real-engine explain.

**Final counts.** Engine 31 files / 225 tests; main `pnpm check` 77 files /
894 tests; `format:check`; extension + Mac webview builds; both headless
smokes (4 underlines / 1 overlay; both Mac panels, no JS errors); legacy
HTTP extension vitest 19 files / 273 tests, Playwright mock 225 passed and
real 179 passed. LaunchAgent restarted with the final build; `/health`
ok/rules/ai true.

**Owner only, not attempted:** `/rewrite` fast-fallback contract wording
sign-off, macOS Accessibility permission, logged-in Google Docs/Gmail/etc.
checks, signing/notarization.

## 14. 2026-11-20 — bug hunt: zero known open bugs, hardening + flake fix

Engine commits `91e5b2b`, `f68d3a4`, `7eb08cd`, `d0d2bd4`, `85da0a2`
(merged into `main` as `3341dd0` + `6d71a94`); UI commit `0b4e960`.
Method: fresh three-config baseline, then a direct robustness probe of
every engine endpoint (bad/empty/huge/concurrent input), the full UI
gate, real-engine student flows, and a re-verification that all 44
historical BUGS-* findings are still fixed.

**Bugs found and fixed (each with a regression test that fails before
and passes after, one commit per cause):**

1. **Huge-paste 500 (P1).** Any single paragraph or joined batch over
   LanguageTool's 200k cap failed the entire `/check` and `/check/fast`
   with HTTP 500. Sentence-boundary chunking into ≤100k requests with
   exact offset mapping (engine `91e5b2b`); the 1.7 M-char repro now
   returns 200 with planted mistakes found in every chunk.
2. **LanguageTool JVM OOM death (P1, proven by the new exit log).**
   Giant near-cap picky analyses killed the 512m JVM twice; the storm's
   500s were the same OOM surfacing. `-Xmx1024m`, the 100k request cap,
   an 8-slot semaphore pacing `/v2/check` to LT's own thread pool and a
   250 ms 5xx backoff (engine `d0d2bd4`). The exact killing sequence now
   leaves the same LT PID healthy minutes later.
3. **Silent failures (P2).** 500s and LT JVM exits were never logged;
   now both are (engine `7eb08cd`, `f68d3a4`) — the LT-exit line with a
   bounded stderr tail is what captured the OOM proof.
4. **Synonyms double-click flake (P2, root-caused).** A stale
   `adapter.text` sliced with live-selection offsets opened a bogus
   menu for a word that was not clicked; fixed with an `adapter.read()`
   re-sync plus close-on-new-dblclick, and pinned by a deterministic
   e2e that reproduces the historical flake signature (UI `0b4e960`).
5. **Cold-start `/health` flicker (P2, fixed after the double gate).**
   The proxy's first response after a cold boot exceeded the health
   probe's 1.5 s budget, so the first calls reported `ai:false` for ~10 s.
   New `src/ai/warmup.ts` runs that first slow probe in the background at
   boot — honest by construction (`/health` still measures every call;
   skipped when no key is configured). Verified live: the first health
   response after a kickstart is now `ok/rules/ai` all true.

**Accuracy, frozen held-out v2 (0 upstream errors in every quoted run):**

| Config           |    Baseline P/R/F1 |           Final P/R/F1 | Clean flags |
| ---------------- | -----------------: | ---------------------: | ----------: |
| Local rules      | 98.2 / 47.9 / 64.4 |              identical |        0.0% |
| Rules + local LT | 90.7 / 83.8 / 87.1 |              identical |        2.4% |
| Full (Haiku 5.5) | 91.3 / 98.3 / 94.7 | **92.0 / 98.3 / 95.0** |  3.6 → 2.4% |

The deterministic configs are byte-identical across all four runs; the
full pipeline closed at the best recorded numbers, with precision up and
clean flags down. Live HTTP `/check`: P 92.0 /
R 98.3 / F1 95.0, clean 2.41%, p95 2.63 s, 0 errors — unchanged from the
2026-11-19 record, so the hardening cost no accuracy.

**Final counts and the remaining open list live in
[STATUS-engine.md](STATUS-engine.md) (2026-11-20 section),
[STATUS-extension.md](STATUS-extension.md) and `docs/TASKS.md`.**

**Owner only, not attempted:** `/rewrite` fast-fallback contract wording
sign-off, macOS Accessibility permission, logged-in Google Docs/Gmail
etc. checks, signing/notarization.
