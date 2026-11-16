# Q18 — Deep core algorithm review (read-only)

Scope: the merged core sources named in the task — `packages/core/grammar/rules/**`,
`packages/core/grammar/engine/**`, `packages/core/readability/**`,
`packages/core/cache/**`, `packages/core/facade/**`, and `packages/core/src/types.ts`.
No code was modified. `pnpm check` passes on this worktree (typecheck, lint,
35 test files / 326 tests).

Method: static reading of every source file, cross-checking against the SPEC §4
contract (`Issue.original === text.slice(start, end)`, absolute 0-based
inclusive/exclusive offsets, deterministic ordering, no throws on unusual
input). Two findings (1 and 3) were additionally reproduced by executing the
actual modules with Node 24 type-stripping; their observed output is quoted.

Severity: **blocker** = silently loses or corrupts results in the normal typing
flow; **major** = materially wrong output or stale state in normal use;
**minor** = accuracy/robustness/performance edge cases.

---

## 1. BLOCKER — Incremental prefix reuse drops issues that cross the changed-region boundary

**Location:** `packages/core/cache/createChecker.ts:76–109` (specifically the
`baseIssues` filter at `:85`, the `keptFresh` filter at `:99`, and the cache
write at `:112`).

**Evidence:**

- `baseIssues` keeps only prefix issues with `issue.end <= fromIndex` (`:85`).
- `keptFresh` discards every issue produced by the raw check with
  `issue.start < fromIndex` (`:99`).

An issue that *starts* in the cached prefix and *ends* in the newly typed region
satisfies neither condition, so it is discarded by both paths. The incomplete
result is then stored in the cache at `:112` and served for every later request
of that exact text, so the loss is permanent until `clear()`.

Reproduced against the real `createChecker` (raw checker always reports the
whole-text repeated-word issue):

```
flush("hello ")        -> []                 // prefix cached, no issue yet
flush("hello hello")   -> []                 // BUG: expected 1 issue
fresh checker("hello hello") -> ["hello hello"]
re-flush("hello hello")      -> []            // incomplete result re-served from cache
```

This is the primary use case: typing one word at a time. Sentence-wide rules
(`long-sentence`, `passive-voice`, readability `difficult-sentence`, spell
issues at the join) can all be lost this way. The doc comment at `:19–22`
claims those issues are "deduplicated against the cached prefix issues", but
the code *filters* them rather than deduplicating.

**Proposed fix:** Do not discard issues based on `start`/`end`. Merge
`[...baseIssues, ...freshIssues]` and rely on the existing `issueKey` dedupe
(`:101–109`) to collapse the prefix issues that the raw check re-reported.
Concretely, remove the `.filter((issue) => issue.start >= fromIndex)` at `:99`
(and widen the `end <= fromIndex` test at `:85` to keep all prefix issues).
If the intent is to truly skip re-analysis of the prefix, the raw check must
guarantee that no issue can span `fromIndex`; since the injected rules/readability
checkers cannot make that guarantee, treat `fromIndex` as a hint only. Add a
regression test asserting that a cross-boundary issue survives
`flush(prefix); flush(prefix + suffix)`.

---

## 2. MAJOR — Cache is keyed by text alone, so injected-input changes (personal dictionary, locale) never invalidate it

**Location:** `packages/core/cache/createChecker.ts:49`, `:70–74`, `:111–112`;
`packages/core/facade/index.ts:54–73` (options captured at `:55–62`, context
built at `:64–65`).

**Evidence:** The cache key is the raw `text` string (`cache.get(text)` /
`cache.set(text, ...)`). `createQuillCheck` captures `locale` and the
`personalDictionary` object once at construction (`:56–57`) and builds each
`CheckContext` from those captured values (`:65`). `PersonalDictionary` is
mutable (`has/add/remove`, `types.ts:50–55`), and the cards' "Add to dictionary"
action mutates it. After a word is added, re-checking the *same* text returns the
cached issue (and the spell checker is not even re-invoked, see the existing
test `createChecker.test.ts:127–139`), so the user's fix does not take effect.
The same applies to a locale change made by reconstructing checkers with a new
dictionary.

**Proposed fix:** Give the facade an invalidation hook tied to its inputs: e.g.
a monotonically increasing `epoch` supplied by the caller and included in the
cache key (`text + '\u0000' + epoch`), bumped on dictionary/locale changes; or
have `createQuillCheck` call `checker.clear()` whenever the injected
dictionary's `add`/`remove` is invoked (wrap the dictionary); or extend
`Checker` with an explicit `invalidate()` and have the integration layer call
it after a "Add to dictionary" message. At minimum, document that callers must
call `clear()` after mutating any injected input.

---

## 3. MAJOR — Syllable heuristic undercounts silent-`e` words once a suffix is added, biasing every Flesch score

**Location:** `packages/core/readability/stats.ts:269–306`, specifically the
silent-`e` subtraction guard at `:293–303`; exception tables at `:85–123` and
`:130–176`.

**Evidence:** The `groups--` rule only runs when the *last* letter is `e`. For a
silent-`e` base word with a suffix, the final letter is `s`/`d`, so the
subtraction is skipped and an extra syllable is counted. Observed with the real
`countSyllables`:

```
make 1   makes 2
take 1   takes 2
give 1   gives 2
move 1   moves 2
use  1   uses  2
hope 1   hopes 2
```

These should all be 1 syllable. Because `words/sentences` is fine but
`syllables/words` is inflated, Flesch Reading Ease is pushed down and
Flesch–Kincaid grade up; the effect grows with ordinary third-person prose.
(The Flesch *formulas themselves* in `packages/core/readability/scores.ts:32–33`
and `:41` are correct and the published reference example in
`readability.test.ts:67–86` matches.)

**Proposed fix:** Normalise common suffixes before the vowel-group pass, or
perform the silent-`e` subtraction when the word ends in `e` **or** in
`e + (s|d|es|ed)` while the letter before the `e` is a consonant (e.g.
`/[^aeiou]e(?:s|d)?$/`), excluding `-le`/`-ee` as today. Add cases such as
`makes`, `takes`, `gives`, `hopes`, `uses` to `SYLLABLE_EXCEPTIONS` as an
interim measure.

---

## 4. MINOR — `splitSentences` creates false boundaries after dotted acronyms/initialisms

**Location:** `packages/core/readability/stats.ts:200–253` (`ABBREVIATIONS` at
`:32–76`; boundary test at `:218–232`), contrasted with the spec goal at
`:196–198`.

**Evidence:** `isAbbreviation` is a flat set lookup on the compacted token. A
dotted initialism such as `U.S.A.` compacts to `USA`, which is not in the set,
so `isInitial` is false (`token.length === 5`), `isAbbreviation` is false, and a
space after the final dot makes `isBoundary` true. `"The U.S.A. team won."` is
therefore split into two sentences. Likewise `a.m.`, `p.m.`, `Ph.D.`, `U.K.`
(the set contains `uk` but not the dotted form `u.k` compact `uk` — that one is
covered, but `U.S.A.` is not). Wrong sentence counts change both Flesch scores
and can seed spurious `difficult-sentence` issues in `analyze.ts:51–71`.

**Proposed fix:** Before the flat-set lookup, detect dotted initialisms with
`/^(?:[A-Za-z]\.)+$/` (or the token regex `[A-Za-z]+(?:\.[A-Za-z]+)*` with all
segments of length 1) and treat them as non-boundaries. Also add the compact
forms of common initialisms (`usa`, `uk` already, `phd`, `am`, `pm`) to the set.

---

## 5. MINOR — Two different sentence splitters disagree, so long-sentence and readability issues cover different ranges

**Location:** `packages/core/grammar/rules/util.ts:148–183` (`sentenceRanges`,
used by `style.ts:53–68`) versus `packages/core/readability/stats.ts:200–253`
(`splitSentences`, used by `analyze.ts:51`).

**Evidence:** The rules splitter ends a sentence at any `.!?` followed by
whitespace (`:157–168`), so `sentenceRanges("Mr. Smith went home.")` yields a
one-word sentence `"Mr."`. The readability splitter deliberately suppresses
abbreviation dots (`:218–232`) and yields the whole sentence as one span. For
the same input the two subsystems therefore report different sentence
boundaries and different word counts, which can produce inconsistent underline
ranges in the UI even when both are individually "valid".

**Proposed fix:** Export one canonical sentence splitter (the readability
`splitSentences` is the more robust one) from a shared module and have both
`sentenceRanges` and `analyzeReadability` consume it. This is a contract
change (new shared export) to be made by the lead, not by this reviewer.

---

## 6. MINOR — `repeated-word` flags only the first pair of a 3+ run and fires across line breaks

**Location:** `packages/core/grammar/rules/grammar.ts:10–33`, regex at `:17`
(`/\b(\w+)\s+\1\b/gi`).

**Evidence:** `String.matchAll` yields non-overlapping matches, so
`"the the the"` produces one issue covering only the first two occurrences:
verified `[...'the the the'.matchAll(/\b(\w+)\s+\1\b/gi)].map(m => m[0]) ===
['the the']`. The third occurrence is never flagged. In addition, `\s+`
includes `\n`, so a word repeated at the start of the next line is treated as a
repeated word, which is usually a false positive (line wrapping, not a typo).

**Proposed fix:** Use a lookahead-based pattern such as
`/\b(\w+)(?:\s+\1)+\b/gi` to capture the whole run, or iterate with a
lookahead so every adjacent pair is reported; restrict the separator to
`[ \t]+` (or `[^\S\r\n]+`) if cross-line matches are undesirable. Emit the
replacement using the first capture, as today.

---

## 7. MINOR — `i-pronoun` (and `sentence-start-lowercase`) fire on common identifiers such as `i.e.`

**Location:** `packages/core/grammar/rules/capitalization.ts:38–48`, pattern at
`:46` (`/\bi\b/g`); related: `sentence-start` pattern at `:17`.

**Evidence:** `\bi\b` matches the `i` of `i.e.` (`.` is a non-word boundary), so
the rule emits "Capitalise I" with replacement `"I"` for the abbreviation,
suggesting the incorrect `"I.e."`. The same rule flags a lone `i` in file
paths / URLs such as `~/i/file`. `sentenceStartLowercaseRule` fires on the
lowercase word after `e.g. ` / `i.e. ` because its boundary pattern only
recognises `.!?` followed by whitespace and does not consult the abbreviation
list used by the readability splitter.

**Proposed fix:** Skip a match when it is immediately followed by `.` and
another letter (`/\bi\b(?!\.[A-Za-z])/g`), and share the readability
`ABBREVIATIONS` set when deciding whether a dot introduces a new sentence.

---

## 8. MINOR — `flush()` leaves a pending debounced callback armed

**Location:** `packages/core/cache/createChecker.ts:125–127` (`flush`) and
`:129–143` (`request`).

**Evidence:** `flush(text)` computes synchronously but neither clears the
current `timer` nor resets `pending`. Calling `request(A, cb)` followed by
`flush(B)` still fires `cb` with A's result after the debounce window. Only
`clear()` (`:145–152`) cancels timers. The SPEC §5 surface lists `flush` as
"force an immediate check"; a stale callback afterwards is surprising and can
overwrite newer UI state if a caller uses both.

**Proposed fix:** In `flush`, call `clearTimeout(timer)` and set
`timer = null; pending = null` before computing (or document clearly that
`flush` is independent of pending requests and callers must use `clear()`).

---

## 9. MINOR — Engine does not enforce the SPEC §4 offset/`original` contract on rule output

**Location:** `packages/core/grammar/engine/engine.ts:16–38` (`checkRule` /
`runRules`) and `packages/core/grammar/engine/issues.ts:67–102` (sort/dedupe/
overlap helpers, which assume valid ranges).

**Evidence:** A `Rule` (or any injected checker) returning
`start < 0`, `end > text.length`, `start >= end`, or an `original` that does not
equal `text.slice(start, end)` is passed through unchanged; `checkRule` only
validates that the return value is an array (`:20`). Every shipped rule uses
`makeIssue` (`rules/util.ts:21–43`), which derives `original` from the text, so
this is not an active bug in the merged rules — but the facade's injected
`spell`/`grammar`/`readability` functions (`facade/types.ts:19`) come from other
packages, and a bad issue would reach the content overlay and suggestion card,
producing misplaced underlines or out-of-range DOM ranges.

**Proposed fix:** In `runRules`, drop or normalise issues failing the contract:
`start >= 0 && start < end && end <= context.text.length &&
issue.original === context.text.slice(start, end)`. Report dropped issues via
a test rather than throwing (checkers must not throw).

---

## 10. MINOR — Deduplication keys are inconsistent across engine, cache and facade

**Location:** `packages/core/grammar/engine/issues.ts:25–40` (`identityKey`),
`packages/core/cache/createChecker.ts:32–34` (`issueKey`),
`packages/core/facade/combine.ts:19–21` (`issueIdentity`).

**Evidence:** The engine key includes `category`, `severity`, `title`,
`message` and `replacements`; the cache and facade keys include only
`ruleId + start + end + original`. Two issues from the same rule at the same
span but with different replacements/severity are therefore kept distinct by
the engine yet collapsed by the facade and cache. Different layers can give
different issue counts for the same input, undermining the "stable rule id +
exact span" identity model.

**Proposed fix:** Export a single `issueIdentity` from `@quill/core` (lead-owned
contract change) and use it in all three places, or at minimum make the three
keys include the same fields.

---

## 11. MINOR — `splitSentences` rewrites the whole prefix at every dot (quadratic on long documents)

**Location:** `packages/core/readability/stats.ts:220`, inside the loop at
`:206–248`: `const before = text.slice(0, index);`.

**Evidence:** For each `.!?` the function copies the entire prefix just to
extract the preceding token with a regex. On a document with many periods this
is O(dots × length) string copying. It is functionally correct but needlessly
expensive for the "large document" smoke-test scenario (Q12).

**Proposed fix:** Scan backwards from `index-1` to the previous whitespace to
extract the token in place, or keep a rolling `lastTokenStart` while iterating,
instead of slicing the prefix.

---

## Verified correct (no findings)

- **Flesch formulas** (`scores.ts:19–43`) match the published equations; the
  reference example in `readability.test.ts:67–86` scores ~30.95 ease / ~12.17
  grade as expected. Offsets from `splitSentences`/`analyzeReadability` slice
  the original text (`stats.ts:189`, `analyze.ts:58–69`) and are bounds-checked
  at `analyze.ts:52–54`.
- **Rule offset construction** uniformly uses `makeIssue` with
  `original: text.slice(start, end)` (`rules/util.ts:40`), and `match.index ?? 0`
  guards the one place `RegExpMatchArray.index` is read
  (`rules/util.ts:108`, `:135`, `grammar.ts:18`, etc.). No rule was found that
  crashes on empty/odd input; `checkRule` and `runChecker` wrap rule calls in
  `try/catch` (`engine.ts:17–24`, `facade/index.ts:37–45`).
- **Deterministic ordering**: `sortIssues`, `resolveOverlaps`, `compareBest`
  (`issues.ts:47–102`) and `combineIssues` (`combine.ts:47–52`) all use explicit
  tie-breakers (severity, length, start, identity). Engine overlap tests
  (`issues.test.ts:102–112`) confirm input-order independence.
- **Timer hygiene in `clear()`**: `clearTimeout`, `timer = null`, `pending =
  null`, `cache.clear()` (`createChecker.ts:145–152`); no timer leak there.
  (The residual `flush()` case is finding 8.)
- **No AI/network code** in any reviewed file: no `fetch`, XHR, WebSocket,
  axios, model SDK imports; the only AI seam remains `packages/core/ai/Provider.ts`.

## Contract changes requested (lead-owned; not made here)

1. A shared `issueIdentity` helper in `@quill/core` for use by engine, cache and
   facade (finding 10).
2. A canonical exported sentence splitter shared by rules and readability
   (finding 5).
3. Either `Checker.invalidate()` or an `epoch`/generation parameter on
   `createChecker` so the facade can invalidate its cache when the personal
   dictionary or locale changes (finding 2).

## Incomplete / not reviewed

- Only the core areas listed in the task were reviewed; `packages/core/spell/**`,
  `packages/core/audit/**` and the extension/Mac layers were out of scope.
- Findings 1–3 are reproducible defects; the remaining findings are edge cases
  or latent contract risks. No code was changed and no tests were added, per the
  read-only task.
