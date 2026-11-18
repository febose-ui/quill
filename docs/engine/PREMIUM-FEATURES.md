# Premium-parity features (2026-11-18)

Grammarly's paid tier gates plagiarism checks, auto-citations, per-category
performance dials and AI summarisation. Quill's equivalents are all local and
all free. This note records what each endpoint does and its limits.

## POST /originality — the plagiarism-check counterpart

Grammarly compares against a licensed web + academic corpus. Quill cannot
honestly claim that offline, so the local equivalent is **cross-document
similarity**: every deliberate scan indexes the text, and later scans report
verbatim passages shared with any previously scanned document.

- Storage: SQLite (`data/originality.db`), tables `originality_documents`
  and `originality_shingles`. Nothing is ever stored by `/check`; only an
  explicit `/originality` scan writes to the index.
- Matching: normalized (lowercased, punctuation-stripped) 8-word shingles,
  SHA-256 hashed. Runs of matching shingles (gap ≤ 2) merge into one passage;
  passages ≥ 8 words are reported with character spans into the scanned text
  and trailing punctuation swallowed so quotes read as sentences.
- The scan's own document row is excluded; an earlier identical copy is
  honestly reported at ~100% overlap.
- Response: `documentId`, `title`, `words`, `matches[]` (per match: title,
  words, `matchedWords`, `overlap` 0..1, `passages[]`) and a one-line summary.
- Limits: it only knows what was scanned on this Mac. A re-scan of unchanged
  text will match its own earlier copy — that is correct, not a bug.

## POST /citation — the auto-citations counterpart

Deterministic APA 7 / MLA 9 / Chicago 17 / Harvard formatting for web pages,
books and journal articles — the four styles Grammarly's citation tool offers.
No network, no model. Authors are parsed from free text
(`;`/` and ` separated; `Last, First` or `First Last`; `Jr.`/`III` suffixes
kept). Missing fields degrade gracefully and are explained in `notes[]`
(e.g. "No authors given — the title leads the entry."). Each citation carries
a ready-to-paste `bibliography` and an `inText` form. Harvard (added
2026-11-18, the Grammarly-parity completion) follows the Cite-them-right
author–date form: every author inverted ("Doe, J."), year bracketed after the
author list ("edn." editions, "Available at:" web entries with a full
"(Accessed: d Month yyyy)" date, single-quoted article titles, `doi:` without
the https prefix, 4+ authors collapsed to "Doe, J. et al." and "(Doe et al.,
2024)" in text).

## /check `categoryScores` — the per-category dials

`computeCategoryScores` (src/engine/merge.ts) gives each of Correctness /
Clarity / Engagement / Delivery a 0-99 dial using the same weights and
diminishing-density curve as the overall score, floored at 30, 99 for a clean
category, 100 for empty text. Additive: older clients ignore the field.

## Rewrite mode `summarize`

Tenth rewrite mode (SSE contract unchanged): a much shorter summary keeping
key facts, decisions and names, no invented detail. Routed on the same
quality tiers as other modes.

## Verification (2026-11-18)

- Engine: 34 test files / 262 tests PASS (new: citation 14, originality 10,
  category-scores 5, HTTP contract +8); `tsc` clean.
- Frozen v2 HTTP validation after the merge (cold service, validation only):
  **P 91.4 / R 90.6 / F1 91.0**, clean flags 2.41%, errors 0, p95 3882 ms —
  at or above the recorded baseline (90.9/85.5/88.1, clean 2.4%).
- Live spot checks on 127.0.0.1:8730: `/health` ok/rules/ai true; `/check`
  returns `categoryScores` + `aiWriting`; `/citation` formats all three
  styles; two `/originality` scans produce the expected 68% overlap match;
  `summarize` streams a faithful 60-word summary of a 78-word source.
