# R1 — Core algorithms bug review (read-only)

Scope: `packages/core/spell/**`, `packages/core/grammar/rules/**`,
`packages/core/grammar/engine/**`, `packages/core/readability/**`.

Base: `quill-v2` @ `7be5957`. No code, config or tests were modified.
Reproductions used temporary scratch test files inside this worktree, which
were deleted before this report was written. Baseline `pnpm exec vitest run`
over the four scopes passes (6 files / 140 tests).

Severity key: **blocker** = silently loses/corrupts normal results; **major** =
materially wrong output or a crash/freeze on realistic input; **minor** =
accuracy/robustness edge case or latent contract risk.

Total findings: **9** (1 major, 8 minor). No blockers.

---

## 1. MAJOR — `check()` / `suggest()` freeze and OOM on long unknown words

**Location:** `packages/core/spell/index.ts:137` (`speller.suggest(word)` inside
`check`), and the public `suggest()` at `:108-115`.

**What breaks:** `nspell.suggest()` has super-linear time and memory cost in the
length of the word. `check()` calls it for every word `correct()` rejects, with
no length guard. A pasted long letter-only token (base64 blob, hash, long
identifier, concatenated slug) makes the checker hang for seconds or exhaust
the JS heap and kill the worker/extension host. Because `check()` is on the
per-keystroke path, this is a user-visible freeze/crash, not a theoretical edge
case.

**Reproduce** (scratch Vitest test, `check()` on `'x'.repeat(n)`, en-GB, inert
personal dictionary; wall time includes one-time dictionary init):

```
n=100   -> ~440 ms, 1 issue
n=300   -> ~3.3 s,  1 issue
n=600   -> ~10.1 s, 1 issue
n=1000  -> "FATAL ERROR: CALL_AND_RETRY_LAST Allocation failed - JavaScript
            heap out of memory" with --max-old-space-size=768
n=5000  -> OOM after ~96 s at the default ~4 GB heap
```

Control: `checkWord('x'.repeat(5000))` returns `false` immediately — it only
calls `correct()`, confirming `suggest()` is the culprit.

**Proposed fix:** Cap suggestion generation. In both `suggest(word)` and
`check()`, skip `suggest()` when `word.length` exceeds a small bound (e.g. 64),
e.g.:

```ts
const MAX_SUGGEST_WORD_LENGTH = 64;
// in check(): keep the issue from correct()===false, but with no replacements
let rawSuggestions: unknown = [];
if (!correct && word.length <= MAX_SUGGEST_WORD_LENGTH) {
  rawSuggestions = speller.suggest(word);
}
```

The misspelling is still reported; only the (unusable, enormous) suggestion
list is dropped. Add a test asserting `check()` on a 1000-char token returns
within a small time budget and does not throw.

---

## 2. MINOR — `its-apostrophe` fires on the quoted word `'its'`

**Location:** `packages/core/grammar/rules/grammar.ts:82`
(`/\bits'(?![A-Za-z])/gi`).

**What breaks:** The pattern intends to catch the incorrect possessive `its'`.
But the closing apostrophe of a quoted word, as in `The word 'its' is
possessive.`, is also a non-letter after `its`, so the rule emits an **error**-
severity issue with the bogus fix `it's`. The note explicitly (and wrongly)
claims `"its'" is never correct`.

**Reproduce:**

```
rule('its-apostrophe').check("The word 'its' is possessive.")
  -> [{ original: "its'", ... , replacements: [{ value: "it's" }] }]
rule('its-apostrophe').check('The "its" here.')  -> []   (double quotes are fine)
The existing negative fixture 'The its handle is broken.' -> [] (fine)
```

**Proposed fix:** Require that the apostrophe is not an opening quote before
the token. E.g. use a lookbehind and a positive following-boundary:

```ts
pattern: /(?<!['’])\bits'(?![A-Za-z])/gi,
```

or explicitly skip a match when `text[match.index - 1]` is `'` or `’` (or `"`).
Keep the existing negative lookahead.

---

## 3. MINOR — `i-pronoun` and `sentence-start-lowercase` fire on `i.e.` / `e.g.`

**Location:** `packages/core/grammar/rules/capitalization.ts:46`
(`/\bi\b/g`) and `:17` (`/(?:^|[.!?]\s+)([a-z])/g`).

**What breaks:** `\bi\b` matches the `i` in `i.e.` because the following `.` is
a word boundary, producing an **error**-severity "Capitalise I" with the wrong
replacement `I.e.`. `sentence-start-lowercase` treats the lowercase word after
`e.g. ` / `i.e. ` as a sentence start and flags it too. These fire on ordinary
academic/technical prose.

**Reproduce:**

```
'i.e. this is fine'       i-pronoun -> ['i'];  sentence-start -> ['i','t']
'See i.e. this example'   i-pronoun -> ['i'];  sentence-start -> ['t']
'Use e.g. this one'       i-pronoun -> [];     sentence-start -> ['t']
```

**Proposed fix:** Add `(?!\.[A-Za-z])` to the i-pronoun pattern so `i.` followed
by a letter is skipped. For `sentence-start-lowercase`, reject a match when the
punctuation belongs to a known abbreviation (`e.g`, `i.e`, `etc`, `Mr`, `Dr`,
…), reusing the `ABBREVIATIONS` set from `readability/stats.ts` (or a small
shared constant) rather than assuming every `.` ends a sentence.

---

## 4. MINOR — `repeated-word` misses the 3rd+ word of a run and fires across newlines

**Location:** `packages/core/grammar/rules/grammar.ts:17`
(`/\b(\w+)\s+\1\b/gi`).

**What breaks:** `String.prototype.matchAll` yields non-overlapping matches, so
a run of three or more identical words only reports the first pair. In
addition, `\s+` includes `\n`, so a word wrapped onto the next line is flagged
as a repeated word (a normal line-wrap false positive).

**Reproduce:**

```
'the the the'      -> ['the the']          (third 'the' missed)
'the the the the'  -> ['the the','the the'] (pairs only)
'hello\nhello'     -> ['hello\nhello']     (false positive on line wrap)
```

**Proposed fix:** Match the whole run with a repeated group and restrict the
separator to horizontal whitespace:

```ts
scanAsIssues(context.text, /\b(\w+)(?:[ \t]+\1)+\b/gi, ...)
```

Emit the replacement using capture 1 as today (collapsing the run to one word).

---

## 5. MINOR — `splitSentences` creates false boundaries after dotted initialisms

**Location:** `packages/core/readability/stats.ts:218-232` (boundary decision;
token regex at `:221`, `ABBREVIATIONS` at `:32-76`).

**What breaks:** The compacted-token lookup only knows flat abbreviations. A
dotted initialism such as `U.S.A.` compacts to `usa`, which is not in the set,
so the dot is treated as a sentence terminator. Wrong sentence counts feed
directly into both Flesch formulas and can seed spurious `difficult-sentence`
issues from `analyze.ts:51-71`.

**Reproduce:**

```
'The U.S.A. team won.'      -> 2 sentences: ['The U.S.A.', 'team won.']
'He has a Ph.D. degree.'    -> 2 sentences: ['He has a Ph.D.', 'degree.']
'The U.K. team won.'        -> 2 sentences: ['The U.K.', 'team won.']
('It is 5 a.m. now.'        -> 1, because 'am'/'pm' happen to be in the set)
```

**Proposed fix:** Before the flat-set lookup, detect dotted initialisms with
`/^(?:[A-Za-z]\.)+$/` on the raw token (or check that every segment of
`token.split('.')` has length 1) and set `isBoundary = false`. Add compact
forms `usa`, `phd`, `uk`, etc. to `ABBREVIATIONS` for the non-dotted case.

---

## 6. MINOR — Readability word tokenizer fragments accented words and drops non-Latin scripts

**Location:** `packages/core/readability/stats.ts:79`
(`const WORD_PATTERN = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;`), used by
`extractWords` at `:256-263`.

**What breaks:** Only ASCII letters form word tokens. An accented English word
is split at the diacritic into multiple tokens, inflating `words` (and the
syllable total), while an entirely non-Latin sentence yields 0 words. Both
distort `words/sentences` and `syllables/words`, so the Flesch scores and the
`level` band can be materially wrong.

**Reproduce** (`sentenceStats`):

```
'Café naïve résumé.'    -> { words: 5, syllables: 5 }   (should be 3 words)
'The café is nice.'     -> { words: 4, ... }            ('café' -> 'caf')
'Ελληνικά κείμενο.'     -> { words: 0, syllables: 0 }
'你好 世界'              -> { words: 0, syllables: 0 }
```

For the first example Flesch Reading Ease computes to ~117 ("very-easy")
instead of ~63 ("standard") — a different band.

**Proposed fix:** Use the Unicode-aware pattern already used by the spell
checker: `/[\p{L}]+(?:['’][\p{L}]+)*/gu`. `countSyllables` already strips
non-`a-z` characters and returns at least one syllable per token, so non-Latin
tokens will at least be counted as one word each rather than ignored.

---

## 7. MINOR — `wordCount` counts contractions and hyphenated words as multiple words

**Location:** `packages/core/grammar/rules/util.ts:187`
(`(text.match(/\b\w+\b/g) ?? []).length;`), consumed by `longSentenceRule`
(`style.ts:53-56`).

**What breaks:** `\b\w+\b` splits on apostrophes, hyphens and decimal points, so
`don't` counts as 2 words, `state-of-the-art` as 4, and `3.14` as 2. This
inflates the word count used by the long-sentence rule and causes false
positives on sentences that use many contractions.

**Reproduce:**

```
"A sentence of 16 × \"don't\"."  -> long-sentence issue fired (counted 32 words)
"A sentence of 16 × 'word'."     -> no issue (counted 16 words)
```

**Proposed fix:** Count tokens with a word pattern that keeps internal
apostrophes, and reuse the readability tokenizer, e.g.
`extractWords(text).length` from `readability/stats.ts`, or
`(text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? []).length`.

---

## 8. MINOR — Two sentence splitters disagree, producing inconsistent underline ranges

**Location:** `packages/core/grammar/rules/util.ts:148-183` (`sentenceRanges`,
used by `style.ts:53`) vs `packages/core/readability/stats.ts:200-253`
(`splitSentences`, used by `analyze.ts:51`).

**What breaks:** The rules splitter ends a sentence at any `.!?` followed by
whitespace, so it emits a one-word sentence `"Mr."`; the readability splitter
suppresses abbreviation dots and keeps the whole sentence. The same text is
therefore segmented differently by `long-sentence` and by `difficult-sentence`,
giving the UI inconsistent word counts and underline ranges.

**Reproduce:**

```
'Mr. Smith went home.'
  sentenceRanges   -> ['Mr.', 'Smith went home.']
  splitSentences   -> ['Mr. Smith went home.']
'Dr. Jones stayed.'
  sentenceRanges   -> ['Dr.', 'Jones stayed.']
  splitSentences   -> ['Dr. Jones stayed.']
```

**Proposed fix:** Export one canonical splitter from a shared module (the
readability `splitSentences` is the more robust one) and have both
`sentenceRanges` and `analyzeReadability` consume it. This is a shared-contract
change and should be coordinated rather than duplicated.

---

## 9. MINOR (latent) — Engine does not enforce the Issue offset/`original` contract

**Location:** `packages/core/grammar/engine/engine.ts:16-38` (`checkRule` /
`runRules`).

**What breaks:** `checkRule` only checks that a rule's return value is an array;
issues with `start < 0`, `end > text.length`, `start >= end`, or an `original`
that is not `text.slice(start, end)` pass through unchanged and are sorted,
deduped and returned. The facade injects `spell`/`grammar`/`readability`
functions from other packages, so a malformed issue would reach the overlay as
a misplaced or out-of-range DOM range. **No shipped rule currently violates the
contract** — they all build issues with `rules/util.ts:21-43` `makeIssue`, which
derives `original` from the text — so this is a latent robustness gap, not an
active failure.

**Reproduce:** `runRules(ctx, [{ ...rule, check: () => [{ start: -5, end:
ctx.text.length + 10, original: 'x', ... }] }])` returns the bad issue unchanged.

**Proposed fix:** In `runRules`, drop (or normalise) issues that fail
`start >= 0 && start < end && end <= context.text.length &&
issue.original === context.text.slice(start, end)`. Do not throw — checkers
must never throw. Add a test with a deliberately malformed injected issue.

---

## Verified correct (no findings)

- **Flesch formulas** (`readability/scores.ts:19-43`): both equations and the
  `readabilityLevel` bands match the published definitions; the reference
  example scores ~30.95 ease / ~12.17 grade as the tests assert.
- **Absolute offsets / `original` slices in every shipped rule and in the spell
  checker**: verified by the fixture tests and by probing empty, emoji, astral
  (`\p{L}`) and combining-accent text — `issue.original === text.slice(start,
  end)` held in all cases; no off-by-one ranges found.
- **Curly-apostrophe contractions in spell**: nspell accepts `don’t` and
  `dog’s` (both `checkWord` and `check`), so smart quotes are not misspelled.
- **Dictionary loading in the browser build**: the esbuild `?raw` plugin
  (`apps/extension/scripts/build.mjs:79-96`) plus the `text` loader inlines both
  `.aff`/`.dic` files; building the MV3 extension produced a 1.3 MB background
  bundle containing both Hunspell `SET UTF-8` headers and `TRY` tables. No
  runtime fetch/XHR/loader.
- **Regex safety in grammar rules**: no catastrophic backtracking observed —
  all 31 rules completed in <50 ms each on adversarial inputs (`'a '.repeat(1000)`,
  `'a'.repeat(5000)`, `'is ' + 'a'.repeat(5000)`, `'.!? '.repeat(2000)`).
- **Deterministic ordering**: `sortIssues`, `dedupeIssues`, `resolveOverlaps`
  and `compareBest` (`engine/issues.ts:47-102`) use full tie-breakers and are
  input-order independent (confirmed by the engine tests and by inspection).
  Overlap resolution's "highest severity, then longer match wins" behaviour is
  documented and intentionally drops lower-priority issues in a conflict.
- **No crashes** on empty, whitespace-only, control-character or very long
  input across all rule checks (`rules.test.ts:270-276`) and the spell checker's
  `checkWord`/`check` (the long-word OOM in finding 1 is a resource limit, not a
  thrown exception).
- **No network / AI code** in any in-scope file; the spell folder's raw imports
  are static and its browser-compatibility guardrail test passes.
