# R2 core infrastructure — bug review

Reviewer: read-only review sub-agent. Base: `quill-v2` @ `7be5957`.
Scope: `packages/core/{cache,facade,engine,analytics,scoring,tone,goals,insights,ai}/**` and `packages/core/src/types.ts`.
All findings below were reproduced with small, throwaway Node scripts run **inside this worktree** (Node 24 `--experimental-strip-types`); no source file was modified and no network/model calls were made.

---

## Finding 1 — MAJOR — Stale/duplicate issues from cached prefix reuse

**File:** `packages/core/cache/createChecker.ts:79-108` (specifically the unconditional prefix reuse at `:82-88` and the dedupe at `:100-108`).

**What breaks.** `compute()` reuses *every* issue from the longest cached prefix and never revalidates it against the new full text. The final dedupe only removes exact duplicates (same `ruleId/start/end/original`); it does **not** remove an issue that is no longer valid, nor an issue whose offsets changed. Any rule whose finding depends on text *after* the issue (whole-sentence/whole-text rules, trailing-context rules, injected checkers) therefore leaves a stale issue in the result, and can produce two overlapping issues for one real problem. The facade's `check` returns a *full* result (`packages/core/facade/index.ts:64-71` ignores `fromIndex`), so the cache's prefix reuse is pure downside for that path.

**Reproduce** (uses the shipped readability rule, no injected checker):

```js
import { createChecker } from './packages/core/cache/createChecker.ts';
import { analyzeReadability } from './packages/core/readability/analyze.ts';

const hard = 'The promulgation of extraordinarily complicated administrative regulations invariably necessitates considerable deliberation';
const extended = hard + ' and the cat sat on the mat and the dog ran and the birds sang and we walked home and it was fun and the sun was bright';

console.log(analyzeReadability(extended).issues);          // -> 1 issue @0-243  (correct)
const checker = createChecker((t) => analyzeReadability(t).issues);
checker.flush(hard);                                       // caches issue @0-124
console.log(checker.flush(extended).issues.map(i => [i.start,i.end]));
// -> [[0,124],[0,243]]  TWO issues: stale @0-124 + fresh @0-243
```

Observed output:
```
fresh(extended):   difficult-sentence@0-243
cached flush(extended): difficult-sentence@0-124, difficult-sentence@0-243
```

**Proposed fix.** When a fresh full-text result is available, trust it as authoritative: drop `baseIssues` entirely (set `fromIndex`-prefix reuse only for genuinely incremental checkers that return *partial* results). A safer general fix: keep a reused prefix issue only if it still validates against the new text (`issue.original === text.slice(issue.start, issue.end)`) **and** a full-text fresh check does not report a conflicting/updated version of it; otherwise let the fresh result win. At minimum, filter `baseIssues` by offset `issue.end <= fromIndex` so boundary-straddling issues are recomputed.

---

## Finding 2 — MAJOR — Cache is not invalidated when checker state (personal dictionary) changes

**File:** `packages/core/cache/createChecker.ts:70-74, 110-111` (cache keyed only by `text`), reached via `packages/core/facade/index.ts:54-73` and `packages/core/engine/index.ts:102-116`.

**What breaks.** Entries are keyed by text alone. The facade captures `personalDictionary`, `locale` and injected checkers by reference, so mutating them (e.g. the user adds a word with `ADD_WORD`, or changes a feature flag) is visible to the raw checker but the cached result keeps being served. This is the documented "add word to dictionary" flow: after adding a word the same text still shows the spelling issue until someone calls `clear()` — and nothing in the API wires `clear()` to a dictionary change.

**Reproduce:**

```js
import { createChecker } from './packages/core/cache/createChecker.ts';
const dict = new Set();
const check = (t) => [...t.matchAll(/[A-Za-z]+/g)].map(m => m[0])
  .filter(w => !dict.has(w)).map(w => ({ ruleId:'spelling', start:0, end:w.length, original:w }));
const checker = createChecker(check);
checker.flush('hello');       // -> [hello]
dict.add('hello');            // user adds the word
checker.flush('hello');       // -> [hello]  STALE (expected [])
checker.clear();
checker.flush('hello');       // -> []  (only clear() fixes it)
```

**Proposed fix.** Make cache validity depend on checker state: include a generation counter in the key (bumped via a `clear()`/invalidate hook the facade calls when the dictionary/locale/options change), or have `createQuillCheck` return a wrapper whose `personalDictionary.add/remove` triggers `clear()`. Longer term, add an optional `keyFor(text)`/`version` to `CheckerOptions` so callers can scope the cache.

---

## Finding 3 — MINOR — `NaN` leaks into `ScoreSignals.issueDensity` and malformed severities silently score as "clean"

**File:** `packages/core/scoring/scoreWriting.ts:45-50`, `:53-58`, `:132-141`, `:203`.

**What breaks.** `weightedIssueCount` indexes a plain object with `weights[issue.severity]`. The function explicitly claims to be "robust to malformed entries", and handles `null`/`undefined`, but a severity string that happens to be an inherited `Object.prototype` key (`'toString'`, `'constructor'`, `'__proto__'`, `'hasOwnProperty'`, …) resolves to a *function* instead of `undefined`. `total += <function>` coerces `total` to a string, so `clarityDensity` becomes `NaN`. `clampScore` hides this in the 0-100 outputs (clarity jumps to a *perfect* 100), but the public `ScoreSignals.issueDensity` field is `NaN`, and two malformed severities with the same meaning get wildly different scores depending on the string.

**Reproduce** (`scoreSignals({ text:'The cat sat on the mat.', issues:[{..., severity:'toString'}] }).issueDensity`):
```
toString         issueDensity= NaN   clarity= 100  overall= 91.75
constructor      issueDensity= NaN   clarity= 100  overall= 91.75
__proto__        issueDensity= NaN   clarity= 100  overall= 91.75
hasOwnProperty   issueDensity= NaN   clarity= 100  overall= 91.75
wat (ordinary unknown) issueDensity= 0.025  clarity= 87.5  overall= 83.75
```

**Proposed fix.** Declare the weight maps with a null prototype (`Object.assign(Object.create(null), {...})`) or guard with `Object.hasOwn(weights, issue.severity) ? weights[issue.severity] : FALLBACK_SEVERITY_WEIGHT`. Apply the same guard in `packages/core/grammar/engine/issues.ts:17-19` and `packages/core/goals/policy.ts:113-115`.

---

## Finding 4 — MINOR — `goalAdherence` returns 0 for a prototype-colliding severity

**File:** `packages/core/goals/goalAdherence.ts:16-24` together with `packages/core/goals/policy.ts:10-15, 113-115`.

**What breaks.** `severityWeight(severity)` uses `SEVERITY_WEIGHT[severity] ?? 0` on a plain object. A severity of `'toString'` resolves to `Object.prototype.toString`; `penalty += <function>` makes `score` `NaN`, and `goalAdherence` maps non-finite to **0**. The intended "unknown severity" fallback is 0 weight (so the score should be ~100), so this is a large, silent scoring error on malformed data.

**Reproduce:** `goalAdherence([issue with severity:'toString'], goals)` returns `0`, while the same issue with `severity:'warning'` returns `94` and with `severity:'wat'` returns `100`.

**Proposed fix.** Same as Finding 3: null-prototype map or `Object.hasOwn` guard in `severityWeight`.

---

## Finding 5 — MINOR — Adherence inconsistency: `buildInsights` fallback uses a different formula

**File:** `packages/core/insights/buildInsights.ts:49-73` and `:100-103`.

**What breaks.** `goalAdherence` is optional. When supplied it is used verbatim (clamped); when absent, `computeGoalAdherence` computes a completely different metric: it counts *all* issues equally (ignores severity), uses issues-per-100-words, and only looks at three goal axes. Consequently the same `(issues, goals, stats)` yields very different adherence depending on whether an optional field was passed. Measured:

```
one info issue    canonical=99   fallback=98
one error issue   canonical=90   fallback=98
two errors        canonical=80   fallback=96
```

Production callers do pass the canonical override, so impact today is limited to standalone/test use, but the payload field is public and the two values are not comparable.

**Proposed fix.** Make the override required in `InsightsInput` (callers already compute it), or have the fallback import and call the canonical `goalAdherence(issues, goals)` so there is exactly one definition. If the standalone constraint must be kept, rename the fallback (e.g. `estimatedAdherence`) so it is not silently substituted for the canonical value.

---

## Finding 6 — MINOR — Cached `CheckResult` is returned by reference; caller mutation poisons the cache

**File:** `packages/core/cache/createChecker.ts:70-74`, `:110-111`, `:124-126`.

**What breaks.** `compute()` stores `result` in the cache and `flush()`/`request()` hand out that same object/array. If a consumer mutates the returned issues (sorting, filtering in place, removing an item), the cached entry is corrupted and every subsequent `flush` of that text returns the mutated data. This contradicts the "safe for the caller to keep" expectation of the engine result.

**Reproduce:**

```js
const c = createChecker(() => [issue]);
c.flush('abc').issues.length = 0;   // caller mutates
c.flush('abc').issues;              // -> []  (was [issue])
```

**Proposed fix.** Return a defensive copy (`{ text, issues: issues.map(i => ({...i, replacements: [...i.replacements]})) }`) from `compute`/`flush`, or `Object.freeze` the cached result and its issues. Combine with Finding 1's fix so the copy is made once per compute.

---

## Finding 7 — MINOR (latent) — `CheckContext.options` is dropped at the facade/engine boundary

**File:** `packages/core/facade/index.ts:65` (`const ctx = { text, locale, personalDictionary }`), `packages/core/facade/types.ts:22-35` (no `options` field in `QuillCheckOptions`), `packages/core/engine/index.ts:73-80` and `:109-116`.

**What breaks.** `CheckContext.options` is part of the shared contract (`packages/core/src/types.ts:62-63`, "feature flags / per-rule tuning"). `runEngineCheck` receives a fully built context including `options`, but builds a fresh facade context without it; `createQuillCheck` has no way to forward options at all. Any injected checker that reads `ctx.options` (e.g. the extension's `checkGrammar`/`checkSpelling`/`checkStyle` flags) silently sees `undefined`. No shipped core checker reads `options` today, so this is currently latent, but it is a genuine cross-boundary contract violation for the injection API the facade exists to provide.

**Proposed fix.** Add `options?: CheckContext['options']` to `QuillCheckOptions`, include it in the facade's `ctx`, and pass `context.options` through in `runEngineCheck`.

---

## Verified correct

- **Debounce / timers:** `createChecker.request` clears the prior timer and overwrites `pending` (newest wins); `clear()` clears timer + pending + cache. No timer leak found, including throw paths in the callback.
- **No mutation of frozen inputs:** `combineIssues` (`facade/combine.ts`), `applyGoals` (`goals/applyGoals.ts`), `buildInsights`, `exportWordLog` and `hydrateWordLog` all copy or read only; the existing frozen-input tests pass by inspection and behave as documented.
- **Goal filtering keeps correctness strict:** `relaxationByCategory` (`goals/policy.ts:28-84`) always leaves `spelling`/`grammar` at 0; no goal dimension downgrades or drops them.
- **Analytics round-trip:** `exportWordLog → hydrateWordLog → exportWordLog` is identity; double-hydration is stable because `hydrateWordLog` clears first; `recordWords` ignores non-finite/non-positive counts; malformed hydrate entries are skipped. Streak/date keys use consistent local-time getters/setters; month/year boundaries and the "today not written yet" rule behave as documented. (A theoretical midnight race exists because `offsetDate` calls `new Date()` per iteration, but it is not practically reproducible.)
- **NaN/Infinity guards:** `clampScore`, `goalProgress`, `sanitizeCount`, `clamp01` and `clampPercent` correctly map non-finite values into range; aside from Findings 3/4 no leak found.
- **Tone detection:** deterministic ranking, verbatim evidence, confidence clamped to [0,1], no evidence fabricated; lookaround-based whole-token matching avoids substring false positives.
- **Barrel / export resolution:** every subpath in `packages/core/package.json` (`./engine`, `./facade`, `./ai`, `./cache`, `./scoring`, `./tone`, `./analytics`, `./goals`, `./insights`, `./spell`, `./grammar/*`, `./readability`) resolves to an existing file and re-exports the documented symbols. No missing/broken barrel.
- **No network / model code** in the scoped modules; `ai/Provider.ts` is a pure `NullProvider` seam.
- **Facade dedupe identity** (`issueIdentity`) is documented as `ruleId+start+end+original`; two genuinely different issues that share all four fields (e.g. differing category/severity) collapse to one. No shipped ruleId collision exists, so this was not counted as a finding, but callers injecting colliding ruleIds could lose an issue.

---

## Total count

**7 findings** — 2 major, 5 minor (one of the minors is latent/no current consumer).
