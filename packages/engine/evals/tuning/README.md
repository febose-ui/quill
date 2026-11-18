# Tuning set (NOT held out)

This is the **only** set that may be used to develop or adjust rules. Unlike
`evals/heldout-v2/`, items here may be inspected alongside rule source and may
be added freely while diagnosing failures.

Discipline:

1. Diagnose a failure on `heldout-v2` only at the level of "which category /
   which kind of mistake is weak" — do not copy its sentences or exact items.
2. Write fresh, independently-authored tuning items here that exercise the
   same general phenomenon.
3. Change the rule. A fix is **rejected** if it adds even one false flag on
   clean tuning text; precision beats recall.
4. Add a unit test for the fix.
5. Re-run the frozen held-out eval to confirm the number moved without a clean
   regression. If any number drops, explain it.

Never edit `evals/heldout-v2/**` to make a test pass.

### Rejected fix: redundant-phrase expansion (2026-11-17)

`wordiness.ts` contains 15 fresh redundant-phrase items and 15 clean near
misses. Fifteen general wordiness rules were added from this set and passed the
tuning precision gate (0 clean false flags). On the frozen held-out set the
fix **added false flags on clean prose**: rules 0% → 1.2%, rules+LT 4.8% →
6.0%, full 4.8% → 7.2%. Per the precision-first rule the fix was reverted in
full, including its unit test. This is a recorded negative result: broad
"redundant phrase" patterns are not safe for this checker without a much more
careful contextual rule. The tuning set stays as evidence and must not be
used to reintroduce the rejected rules without a new precision argument.

### Targeted high-confidence rules (2026-11-17)

Three fresh tuning sets were authored from general English knowledge (no
held-out sentences reused), each with positive and clean near-miss items:

- `targeted-spelling.ts` — 9 positives (7 new exact-word typos: goverment,
  occured, definately, accomodate, neccessary, restaraunt, wich; plus one
  capitalised variant and one existing `recieve` control) and 15 clean near
  misses. Rules added: `MISSPELLED_GOVERMENT`, `MISSPELLED_OCCURED`,
  `MISSPELLED_DEFINATELY`, `MISSPELLED_ACCOMODATE`, `MISSPELLED_NECCESSARY`,
  `MISSPELLED_RESTARAUNT`, `MISSPELLED_WICH`. Every pattern is a whole-word
  match and uses `matchCase` for the replacement.
- `targeted-capitalization.ts` — 8 positives and 16 clean near misses. Rules
  added: `LOWERCASE_MONTH`, `LOWERCASE_CITY`, `LOWERCASE_COUNTRY`,
  `LOWERCASE_COMPANY_MICROSOFT`. Each uses a CLOSED list of unambiguous proper
  nouns plus a narrow context preposition, is case-sensitive, and deliberately
  excludes ambiguous lowercase words (march, may, august, china, turkey,
  jordan, georgia).
- `targeted-runon.ts` — 3 positives and 10 clean near misses. One rule added:
  `COMMA_SPLICE_THEREFORE_MOREOVER`, covering the no-trailing-comma splice with
  `therefore`/`moreover`, which is genuinely different from the existing
  `COMMA_SPLICE_HOWEVER` (that rule requires a trailing comma after the
  connective). Those two connectives are never degree adverbs, so the pattern
  cannot catch a valid `however + adjective` construction.

Precision gate: unit tests in `tests/tuning-accuracy-*.test.ts` assert every
new rule fires on its tuning positive and that no clean near-miss is flagged.

Honest expectation: `spelling` (75% recall on the frozen set) should improve
the most, with `capitalization` (70%) a secondary gain. No broad wordiness
phrases were reintroduced. The held-out harness was NOT run by this lane.

### Tense-clean present guard (2026-11-18)

`tense-present.ts` contains independently authored hard negatives for bare
simple present ("I receive the letter.", "I receive your email.", "I receive
it.") plus positives that carry their own past-time evidence ("Yesterday I
receive your email about the invoice."). Found via a real student flow: the
fast model flagged the clean bare-present sentences as needing "received" with
no time evidence in the text, so a student's Fix-all loop immediately
re-flagged the corrected sentence.

Fix: one boundary sentence added to the shared system prompt — never change a
verb's tense without in-text time evidence. No local rule, no contract change.

Acceptance: direct `/check` probes — all clean items stay clean, all
positives still flagged. Frozen held-out v2 full pipeline (same day baseline
P89.4/R86.3/F1 87.8, clean 4.8%): **P89.6/R88.0/F1 88.8, clean 3.6%**, zero
upstream errors. Precision did not drop and clean flags fell, so the change
is kept. Regression tests: `tests/prompts.test.ts` (the guard text is in the
shared prompt for every genre) and `tests/tuning-tense-present.test.ts`
(item well-formedness + exact non-overlap with held-out text). The behavioral
regression is the real-engine sidepanel spec (Fix all correctness).

### Run-on/fragment recall rules (2026-11-18)

`targeted-runon2.ts` holds fresh positives and clean near-misses for three
uncovered student patterns: comma splices with `consequently`/`nevertheless`/
`nonetheless` lacking the trailing comma; comma splices with a determiner
subject ("The bus was late, we missed the first class."); and standalone
subordinate-clause fragments in formal prose ("Although the survey was
completed."). Three rules were added: `COMMA_SPLICE_CONJUNCT_NOTRAIL`,
`NOUN_SUBJECT_COPULAR_SPLICE`, and `SUBORDINATE_CLAUSE_FRAGMENT` (advisory,
no replacement). Two deliberate exclusions with reasons: `hence` (valid
verbless elliptical "hence the delay"), and `thus`/`instead`/`otherwise`
(valid "thus far", "instead of", "otherwise interesting").

An intermediate `NOUN_SUBJECT_COPULAR_SPLICE` pattern that allowed bare
capitalized words as subjects false-flagged the existing clean control
"Although it was chilly, we were unprepared." (caught by
`tuning-clause-boundaries.test.ts`); the final pattern is anchored to a
closed determiner/pronoun list, which subordinators can never match.

Acceptance: tuning gate — every positive flagged, every clean near-miss
clean in both formal and casual goals. Frozen held-out v2 (morning baseline
-> final): rules P 95.2 -> 95.5 / R 17.1 -> 17.9 / clean 0.0% held;
rules+LT P 87.0 -> 87.2 / R 57.3 -> 58.1 / clean 2.4% held; full
P 89.4 -> 91.0 / R 86.3 (parity) / F1 87.8 -> 88.6 / clean 4.8 -> 2.4%.
Deterministic run-on/fragment recall rose 1/9 -> 2/9; the full pipeline's
run-on recall stays AI-noisy (4-6/9 across the day's runs). Zero upstream
errors.

### Continuation: rejected prompt compression (2026-11-17)

A shorter shared prompt with fresh clause-boundary examples was rejected.
Against the fresh frozen-v2 baseline, full precision rose 88.6 → 89.2% and
clean flags fell 6.0 → 4.8%, but recall fell 86.3 → 84.6% (1.7 points,
over the one-point budget) and run-on/fragment recall fell 55.6 → 44.4%.
The prompt was restored in full. Raw results are preserved in
`docs/engine/evals-history/continuation-rejected-short.json`.

`clause-boundaries.ts` contains independently authored copular comma splices,
subordinate-clause/dialogue controls and prompt examples. The narrow local
rule passes all four positives and ten clean controls, but has no effect on
frozen-v2 rules-only scores. Do not claim that tuning coverage is a measured
held-out recall gain.

An AI-only comparison on the existing 44 hard negatives scored 100% clean
pass for both the baseline and rejected short prompt, with zero errors. This
is not the combined pipeline's clean-pass rate; the final combined result is
reported separately.
