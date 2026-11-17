# `@quill/core/humanize`

A **local, conservative, rule-based rewrite** that makes a passage read a little
more casually. It is the inverse of `@quill/core/ai-detection` in spirit — it
reduces a handful of the surface patterns the detector explains — but it is
**not** a detector evader and never makes a claim about authorship.

- 100% local, synchronous and deterministic. No model, SDK, network, telemetry,
  storage or invented content.
- Pure functions: the input string is only ever read, never mutated.
- Every rewrite is a static, ordered table; each fired family is reported in
  plain English with the exact phrases it replaced.

## API

```ts
import { humanizeText, HUMANIZE_DISCLAIMER } from '@quill/core/humanize';

const result = humanizeText('Furthermore, it is important to note that we do not know.');
// {
//   text: 'Also, we don\'t know.',
//   changed: true,
//   changes: [
//     { id: 'formal-connectives', label: 'Formal connectives', detail: '…' },
//     { id: 'hedge-boilerplate', label: 'Hedge and boilerplate', detail: '…' },
//     { id: 'contractions', label: 'Contractions', detail: '…' },
//   ],
// }

// HUMANIZE_DISCLAIMER ===
// 'Rule-based rewrite — it cannot guarantee how a reader or detector will judge the text.'
```

Types: `HumanizeChange`, `HumanizeResult`, `HumanizeReplacement`, `FamilyOutcome`.

`changed` is `true` only when `result.text !== text`. `changes` lists only the
families that actually fired, in a stable order, and is empty whenever the text
did not change. Empty and whitespace-only input is returned untouched.

## Conversion families

Applied in this fixed order:

1. **Formal connectives → plainer** (`formal-connectives`): `Furthermore,`,
   `Moreover,` and `Additionally,` → `Also,`; `Nevertheless,` → `Still,`;
   `Consequently,`, `Therefore,` and `Thus,` → `So,`; `However,` → `But,`;
   `In conclusion,` and `In summary,` → `Overall,`. Sentence-initial and
   mid-sentence forms are both handled, with capitalisation preserved.
2. **Hedge / boilerplate removal** (`hedge-boilerplate`): drops stock openers
   such as "It is important to note that ", "It should be noted that ",
   "Needless to say, " and "Arguably, " — only at a clause/sentence boundary
   (start of text or after `.!?,;:`), never in the middle of a clause and never
   inside a quote.
3. **Contractions** (`contractions`): `do not` → `don't`, `cannot` → `can't`,
   `will not` → `won't`, `it is` → `it's`, `we are` → `we're`, `they are` →
   `they're`, `you are` → `you're`, `I am` → `I'm`, `is not` → `isn't`,
   `are not` → `aren't`, `does not` → `doesn't`, `did not` → `didn't`.
4. **Filler trims** (`filler-words`): `in order to` → `to`,
   `due to the fact that` → `because`, `at this point in time` → `now`,
   `a wide range of` → `many`, `has the ability to` → `can`.

All matches are word-boundary, case-insensitive, and preserve newlines and
quotes. A simple mask protects backtick code spans, `http(s)://` / `www.` URLs
and matched quoted spans from every family; the mask is recomputed for each
family so index shifts after a rewrite cannot corrupt it.

**Family 5 (rhythm) is intentionally not applied.** The only purely local option
would be deleting the space between two long sentences, which risks fusing them
and changing meaning. The transformer prefers no rhythm change over splicing
sentences or inventing content.

## Exported pure helpers

- `computeEditableMask(text)` — boolean array of editable character positions.
- `rewriteConnectives`, `removeHedgeBoilerplate`, `rewriteContractions`,
  `rewriteFillers` — run one family and return its text, replacements and
  optional change record.
- `HUMANIZE_DISCLAIMER` — the exact disclaimer string (exported as a constant;
  it is not a field on `HumanizeResult`).

## Limitations

- English-only, and it only recognises the exact spellings in the tables above
  (both `'` and `’` are accepted for existing apostrophes in the input).
- Quote protection uses a light tokenizer: a matched pair of `"…"` or `'…'` is
  protected, and a single quote between two word characters is treated as an
  apostrophe rather than a delimiter. Unmatched delimiters are left unprotected
  because their intent is ambiguous. Nested or unusual quoting can therefore
  fool it.
- URL protection covers `http://`, `https://` and `www.` forms; bare domains
  are not specially protected (the phrase tables rarely match them anyway).
- Rewrites are mechanical: removing a hedge can leave a following word in
  lower case, and some substitutions (e.g. "a wide range of" → "many") may need
  a human pass for agreement. The result is a draft, not finished copy.
- It cannot guarantee how any reader or detector will judge the text — hence
  the mandatory disclaimer.

## Tests

`humanize.test.ts` (vitest) covers each family, clean/empty input, determinism,
input immutability, quote/code/URL protection, newline preservation, change-only
when-changed behaviour, the exact disclaimer, absence of `NaN`/`undefined` and
long-input robustness.
