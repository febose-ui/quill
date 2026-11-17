# Held-out v2 — FROZEN accuracy set

This directory is a **frozen held-out evaluation set**. It exists to produce a
number we can quote honestly for Quill's checker.

## The rule

**Never tune, write, or adjust rules against this set. Never derive items from
the engine's rule patterns or from any older corpus. Do not read rule source
while adding or editing items.** Anything created or changed here must come
from independent knowledge of correct English only.

Rule changes are made, if at all, using the separate `evals/tuning/` set. A fix
is rejected if it introduces even one false flag on clean text. Every fix gets
a unit test.

Version 2 corrected six items whose wrong/fix pair was judged acceptable in
both forms on manual review (hm-a-036, hm-a-043, hm-a-044, hm-b-19, hm-b-20,
hm-b-22). This happened before any engine result was seen, so it is a label
correction, not tuning.

Freezing is enforced by `tests/heldout-v2-frozen.test.ts`: it hashes the
canonical dataset and compares it to `meta.ts`. Changing any item, adding or
removing one, or changing an expected offset/fix requires a deliberate version
bump in `meta.ts` plus an update to the hash. A bare edit fails CI.

## Contents

- `types.ts` — item format and the `[[wrong|right]]` marker parser (offsets are exact).
- `mistakes-a.ts`, `mistakes-b.ts` — 120 labelled mistakes across spelling,
  agreement/grammar, tense, punctuation, apostrophes, homophones, articles,
  word choice, run-ons/fragments, capitalization and clarity/wordiness.
- `clean.ts` — 80 near-miss sentences that look wrong but are correct.
- `index.ts` — the combined dataset.
- `meta.ts` — version and frozen hash.
- `harness.ts`, `run.ts`, `report.ts` — scoring and reporting.
- `lt.ts`, `ai.ts` — local LanguageTool and local model-seam runners.

## Registers and languages

Student essays (Geography / Computer Science / Global Perspectives style),
everyday email, casual chat and technical writing; both `en-GB` and `en-US`.

## Running

```sh
pnpm --filter engine build
pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=rules
pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=rules-lt
pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=full
```

The harness appends a clearly marked section to `docs/engine/EVALS.md` and
writes a timestamped JSON under `docs/engine/evals-history/`.
