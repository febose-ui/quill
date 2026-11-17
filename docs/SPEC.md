# Quill v2 — Specification

## 1. Product

Quill is a free, private, open-source writing assistant. It is an alternative to
Grammarly Premium built entirely from local, rule-based checks: spelling
(Hunspell dictionaries via `nspell`, offline), grammar and style rules, and a
Flesch readability score. It ships as a Chrome MV3 extension and a macOS
menu-bar app (Tauri + a Swift accessibility helper).

## 2. Hard constraints (non-negotiable)

1. **Local only.** No telemetry, analytics, or network calls at runtime. No
   `fetch`, `XMLHttpRequest`, `axios`, WebSockets, `fetch` to `localhost`, or
   remote fonts/scripts. Host permissions in the extension are empty.
2. **No AI models.** No Ollama, LanguageTool, LLM SDKs, remote or local model
   runtimes, or AI/API calls of any kind. All checking is deterministic
   TypeScript running locally.
3. **One AI seam only.** `packages/core/ai/Provider.ts` defines a `Provider`
   interface (`rewrite(text, style)`, `tone(text)`) and ships **only**
   `NullProvider`, which returns `"AI not connected"`. The UI displays
   "AI not connected" wherever AI features would go. A real model is added
   later by the lead; no other file may implement or import a model.
4. **No servers.** There is no background HTTP service. The extension's
   background service worker uses only `chrome.runtime` messaging.
5. **Work only inside this repo** (`/Users/ops/quill`). Never read, list, write,
   or run commands outside it. In particular never open `~/.ssh`,
   `~/.cli-proxy-api`, `~/.hermes`, `~/.config`, any `.env` outside this repo,
   keychains, or browser data.
6. **No secrets.** Never print, copy, or commit secrets or API keys.
7. **No global installs, no sudo.** Install dependencies only with `pnpm` inside
   this repo. If a task needs anything outside the repo, stop and ask.
8. **Disjoint file ownership.** Edit only the files listed for your task in
   `docs/TASKS.md`. Never edit another agent's files or the lead-owned scaffold.

## 3. Repository layout and ownership

Lead-owned scaffold — **DO NOT EDIT**:

- `package.json`, `pnpm-workspace.yaml`, `tsconfig*.json`, `eslint.config.js`,
  `.prettierrc.json`, `vitest.config.ts`, `.gitignore`
- `packages/core/package.json`, `packages/core/tsconfig.json`
- `packages/core/src/types.ts`, `packages/core/src/index.ts`,
  `packages/core/src/contract.test.ts`
- `apps/*/package.json`, `apps/*/tsconfig.json`
- `apps/extension/manifest.json`, `apps/extension/shared/messages.ts`
- `docs/SPEC.md`, `docs/TASKS.md`

Agent-owned areas (see `docs/TASKS.md` for the exact per-task list):

| Area                                                            | Owner task       |
| --------------------------------------------------------------- | ---------------- |
| `packages/core/spell/**`                                        | core-spell       |
| `packages/core/grammar/engine/**`                               | core-grammar     |
| `packages/core/grammar/rules/**`                                | core-rules       |
| `packages/core/readability/**`                                  | core-readability |
| `packages/core/ai/**`                                           | core-ai-slot     |
| `packages/core/cache/**`                                        | core-perf        |
| `apps/extension/content/**`                                     | ext-underline    |
| `apps/extension/cards/**`                                       | ext-cards        |
| `apps/extension/popup/**`                                       | ext-popup        |
| `apps/extension/gmail/**`                                       | ext-gmail        |
| `apps/extension/gdocs/**` + `docs/DECISIONS.md`                 | ext-gdocs        |
| `apps/mac/shell/**`                                             | mac-shell        |
| `apps/mac/selection/**`                                         | mac-selection    |
| `apps/mac/ui/**`                                                | mac-ui           |
| `apps/site/**` + `docs/{README,INSTALL,PRIVACY}.md` + `LICENSE` | site-docs        |

`apps/extension/background/**` and final cross-package wiring are reserved for
a later integration task owned by the lead.

## 4. Shared contracts

Import, never redeclare:

- `import type { Issue, CheckContext, CheckResult, Rule, Locale, Severity,
Category, Replacement, PersonalDictionary, Checker } from '@quill/core';`
  — defined in `packages/core/src/types.ts`.
- `import { DEFAULT_SETTINGS, isMessage, type Message, type Settings } from
'@quill/extension/shared/messages';` — the local Chrome message envelope.

Key rules:

- Issue offsets are **absolute, 0-based, inclusive start / exclusive end** into
  `CheckContext.text`, and `issue.original === text.slice(start, end)`.
- `Issue.replacements` is `Replacement[]`; use `[]` when there is no fix.
- Rule IDs are stable, lowercase, hyphenated strings (e.g. `repeated-word`).
- Checkers must not throw on unusual input; return `[]` instead.

## 5. Required public APIs

Each sub-system must export exactly these names from its `index.ts` (or the
named file) so the lead can wire everything together without editing your code.

- **spell** (`@quill/core/spell`): `createSpellChecker(locale?: Locale):
SpellingChecker`, where `SpellingChecker` has `checkWord(word): boolean`,
  `suggest(word): string[]`, `check(context: CheckContext): Issue[]`,
  `dispose(): void`. Load `dictionary-en-gb` / `dictionary-en-us` through
  `nspell` from disk/bundled assets only — never `fetch`.
- **grammar engine** (`@quill/core/grammar/engine`): `runRules(context:
CheckContext, rules: Rule[]): Issue[]`, `createEngine(rules: Rule[])` with
  `.check(context): CheckResult`, plus `sortIssues` and `dedupeIssues`.
- **rules** (`@quill/core/grammar/rules`): `allRules: Rule[]` (>= 25 rules) and
  grouped exports (e.g. `grammarRules`, `styleRules`, `punctuationRules`,
  `capitalizationRules`).
- **readability** (`@quill/core/readability`): `sentenceStats(text)`,
  `fleschReadingEase(text)`, `fleschKincaidGrade(text)`,
  `analyzeReadability(text): ReadabilityResult`, and its own result types.
- **ai** (`packages/core/ai/Provider.ts`): `interface Provider` with
  `rewrite(text: string, style: string): Promise<string>` and
  `tone(text: string): Promise<string>`; `class NullProvider implements
Provider` returning `"AI not connected"`. Nothing else.
- **cache** (`@quill/core/cache`): `createChecker(check, options?): Checker`
  (debounce ~120 ms, newest request wins, cache by text, skip unchanged prefix).
- **content** (`apps/extension/content`): pure helpers `buildDecorationPlan`
  and `issueToRange` exported from a `logic.ts`, plus `start()` / `stop()` that
  observe `<textarea>`, `[contenteditable]`, and `.ark-apa-container` (Gmail)
  and draw underlines in an overlay without mutating user text.
- **cards** (`apps/extension/cards`): `renderSuggestionCard(issue, handlers)`,
  where handlers are `{ onAccept, onIgnore, onAddToDictionary }` sending the
  contract messages.
- **popup** (`apps/extension/popup`): `popup.html`, `options.html`, and TS that
  read/write `Settings` and the personal dictionary through messages; include
  the literal text "AI not connected".
- **gmail** (`apps/extension/gmail`): `isGmailCompose(el)`,
  `observeGmailCompose(onEditor)` and a `README.md` explaining the integration.
- **gdocs** (`apps/extension/gdocs`): a working prototype of the best approach
  plus `docs/DECISIONS.md` with the reasoning (see task 11).
- **mac shell** (`apps/mac/shell`): Tauri config declaring a menu-bar icon and a
  global shortcut (Cmd+Shift+.), and a TS bridge mapping the shortcut to the
  selection helper.
- **mac selection** (`apps/mac/selection`): Swift helper speaking newline-
  delimited JSON on stdin/stdout with commands `get_selection` (returns
  `{ text, start, end }`) and `replace_selection` (takes `text`), using the macOS
  Accessibility API; plus a protocol contract test.
- **mac ui** (`apps/mac/ui`): a results panel component rendering issues,
  readability, and the "AI not connected" state, with happy-dom tests.
- **site** (`apps/site`): static `index.html` landing page, `install.html`,
  `privacy.html`, and the docs files listed above.

## 6. Tooling / definition of done

- Run `pnpm install --offline` in your worktree if `node_modules` is missing,
  then `pnpm check` (typecheck + ESLint + Vitest). It must pass.
- Write unit tests for all non-trivial logic (`*.test.ts` / `*.test.tsx` next to
  the source). DOM tests use `happy-dom` via the `// @vitest-environment
happy-dom` docblock.
- No `any`, no unused vars, no `console.*` in shipped source (tests may log).
- Keep commits small and message them clearly.
- Before reporting back: state files changed, tests added, `pnpm check` result,
  and any contract change you need (do not make it yourself).

## 9. Wave 2 — offline "Grammarly-style" premium features

All of §2 still applies. These features are deterministic and local; there is
still **no AI model, LLM call, network access or server**.

### 9.1 New shared types (lead-owned, in `packages/core/src/types.ts`)

`ScoreSet` (`clarity`, `engagement`, `delivery`, `overall`, each 0–100),
`ToneResult` (`label`, `confidence`, `evidence`), `TextStats` (`words`,
`characters`, `sentences`, `paragraphs`, `readingMinutes`), `WritingGoals`
(`formality`, `audience`, `domain`, `intent`, `tone`, `dailyWordGoal`) and
`InsightsPayload` (scores + tone + stats + `categoryCounts` + `goalAdherence` +
`issueCount`). Import them from `@quill/core` — never redeclare them.

### 9.2 New message contract (lead-owned, `apps/extension/shared/messages.ts`)

`Settings.goals: WritingGoals` plus `DEFAULT_GOALS`; new messages
`GET_GOALS`, `SET_GOALS` (patch), `INSIGHTS_REQUEST` (`requestId`, `text`) and
`INSIGHTS_RESULT` (`requestId`, `insights: InsightsPayload`). All remain local
`chrome.runtime` messages.

### 9.3 Component APIs

- **scoring** (`@quill/core/scoring`): `scoreWriting(input: ScoringInput):
ScoreSet`, where `ScoringInput = { text: string; issues: Issue[]; stats?:
Pick<TextStats,'words'|'sentences'> }`. Sub-scores must be explainable from
  issue density, sentence variety and word choice; clamp to 0–100, no NaN.
- **advanced rules** (`@quill/core/grammar/advanced`): `advancedRules: Rule[]`
  with at least 12 distinct rules covering wordiness, sentence-length variety,
  weak verbs, redundant phrases, vocabulary repetition and UK/US spelling
  consistency, each with positive/negative tests and valid offsets.
- **tone** (`@quill/core/tone`): `detectTone(text): ToneResult`, a heuristic
  based on local word lists and punctuation — never a model.
- **analytics** (`@quill/core/analytics`): `textStats(text): TextStats`,
  `goalProgress(stats, goals)`, `recordWords(count, date?)`, `weeklyStats()`,
  `currentStreak()` with local in-memory storage helpers (persistence is done
  by the UI/background via chrome.storage).
- **goals** (`@quill/core/goals`): `applyGoals(issues: Issue[], goals:
WritingGoals): Issue[]` (filter/down-rank issues by formality/audience/domain/
  intent), `goalAdherence(issues, goals): number` (0–100), `describeGoals(goals)`.
- **insights** (`@quill/core/insights`): `buildInsights(input: InsightsInput):
InsightsPayload`, where `InsightsInput` contains `text`, `issues`, `scores`,
  `tone`, `stats`, `goals`. Pure aggregation only — no sibling subpath imports.
- **side panel** (`apps/extension/sidepanel/**`): `sidepanel.html` plus TS that
  renders score dials, category filters, issue cards, tone, goals and analytics
  from `INSIGHTS_RESULT` / `CHECK_RESULT`; shows "AI not connected".
- **rewrite UI** (`apps/extension/rewrite/**`): a full-sentence rewrite card
  that obtains a `Provider` (only `NullProvider` today) and shows its result;
  with the shipped provider it displays "AI not connected". It must not import
  any model SDK or add a network call.
- **background wiring** (later round): handle
  `GET_GOALS`/`SET_GOALS`/`INSIGHTS_REQUEST` and compute insights from the real
  core modules.
- **Mac insights** (`apps/mac/insights/**`): a panel component that renders an
  `InsightsPayload` with scores, tone and analytics, plus "AI not connected".

## 10. Wave 3 — remove the remaining product limits

Still offline, local and rule-based; no AI/network anywhere.

- New shared types `DailyWords`, `AnalyticsSummary`, and optional
  `InsightsPayload.analytics` (lead-owned `packages/core/src/types.ts`).
- New local messages `EDITOR_TEXT { text }` (content -> background -> side
  panel), `GET_ANALYTICS`, `ANALYTICS_RESULT { analytics }`.
- **Analytics persistence:** `@quill/core/analytics` additionally exports
  `exportWordLog(): DailyWords[]` and `hydrateWordLog(entries)` so the background
  can persist the word log in `chrome.storage.local` and rehydrate it on startup.
  The background records words from real checks and includes
  `InsightsPayload.analytics` in insights replies; the side panel displays it.
- **Live editor mirror:** the content script broadcasts `EDITOR_TEXT` on input;
  the background forwards it locally; the side panel checks and re-renders
  insights from the active editor automatically instead of its own textbox.
- **Gmail:** the dedicated `observeGmailCompose` module is mounted from the
  content entry; observed editors are registered with the generic controller.
- **Google Docs:** the Docs adapter is mounted on Docs pages and its issue plan
  is rendered in the side panel; applying a fix has a real fallback that copies
  the suggested text to the clipboard for manual paste when synthetic input is
  blocked (clipboard write is local, not a network call).
- **Mac:** the Tauri hidden window hosts both the results panel and the insights
  panel with data supplied over local Tauri IPC from the rule engine.
- **Issue navigation:** suggestion cards show "n of N" with next/previous
  controls over all issues in the current check result.
- **Readability:** the syllable heuristic handles silent-`e` words with
  common suffixes so Flesch scores stay accurate.
