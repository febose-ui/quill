# Quill v2 — Final report

Branch: `quill-v2`. All work is in this repo; `main`, `engine`, the external
`.main-fix/` worktree, and all secrets/home-directory paths were left untouched.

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

- **`pnpm check` (typecheck + ESLint + Vitest): PASS** — 56 test files, **583
  tests**. `pnpm format:check` is also clean. This includes the no-network/no-AI guardrail (`packages/core/audit`),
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

## 3. Known issues / limits

1. **No real browser/GUI session was driven.** Loading the unpacked extension
   into a real Chrome profile, typing in live Gmail, and pressing the real
   system-wide Mac shortcut were not possible with the available tools. Those
   paths are covered by build inspection plus happy-dom E2E and fake-based Mac
   flow tests instead.
2. **Google Docs is a prototype, not a shipped integration.** Text is
   canvas-painted, so inline underlines are impossible; the prototype reads
   text, maps issues to a panel plan and documents the chosen approach in
   `docs/DECISIONS.md`. It is not mounted in the built content script, applying
   a fix is a seam only, and selectors were not verified against a signed-in
   Docs session.
3. **Gmail** is handled by the generic content script's `.ark-apa-container`
   detection and MutationObserver; the dedicated `apps/extension/gmail` module
   is a standalone observer and is not separately mounted. Not tested against
   live signed-in Gmail.
4. **Mac runtime** — the Tauri window does not yet mount the results panel, and
   system-wide selection reading requires the macOS Accessibility permission.
   These need a real macOS session to exercise.
5. The card shows the **first issue** of each check result; there is no
   per-issue resolution state in the message contract.
6. Readability syllable counting is a heuristic and slightly undercounts some
   silent-`e` words with suffixes, which can shift Flesch scores a little.
7. Legacy v1 artifacts (`packages/engine`, `packages/extension`,
   `docs/CONTRACT.md`) remain on `main`/`engine` by your explicit choice to keep
   them; they are outside this workspace and outside the compliance scan.
8. The `opencode/hy4-flash-free` model hit its free limit at first launch; all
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

**Wave 2 limits:** tone labels are heuristic (not model-generated); analytics
persistence across sessions must be wired to `chrome.storage` by a host; the
side panel analyzes its own textbox rather than mirroring the active editor
automatically; Google Docs and Mac hosting of the new insights panel remain the
prototypes/limits listed in §3.
