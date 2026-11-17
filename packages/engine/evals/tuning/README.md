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
