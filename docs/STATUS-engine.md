ENGINE DONE

# Quill Engine Status

Last update: 2026-12-26. The dated sections below are in reverse
chronological order; the 2026-12-26 section is authoritative for current
numbers. Older measurements are retained as history.

## 2026-12-26 — learner mistakes, protected names, fewer comma-splice flags

Branch `quill/8h-loop-20261225`, base `9db631c`.

| Frozen v2          |     P |     R |    F1 | Clean false flags | Upstream errors |
| ------------------ | ----: | ----: | ----: | ----------------: | --------------: |
| Rules, before      | 98.2% | 47.9% | 64.4% |              0.0% |               0 |
| Rules, after       | 98.3% | 48.7% | 65.1% |              0.0% |               0 |
| Rules + LT, before | 90.7% | 83.8% | 87.1% |              2.4% |               0 |
| Rules + LT, after  | 90.8% | 84.6% | 87.6% |              2.4% |               0 |

The full pipeline was **not measured**: this machine has no model proxy. For the
same reason the hard-negative run failed on all 44 items and says nothing.

- `src/rules/usage-rules.ts`: 33 closed-list rules for agreement, tense, word
  choice and verb patterns, tuned on `evals/tuning/usage.ts`.
- Accented, hyphenated and mixed-case names, particles inside names ("Estádio da
  Luz") and camelCase identifiers are no longer spell-checked.
- "However" and similar words need a clause before and a new subject after. Over
  210,500 words of documentation and older prose the comma-splice rules went
  from 10 flags, all wrong, to none.
- List markers and code after a full stop are ignored. A question followed by a
  lowercase word now offers a capital.
- Lines written in Portuguese, Spanish, French, German, Italian or Dutch are
  skipped (`src/utils/foreign-text.ts`). With English selected, two Portuguese
  sentences used to get 15 spelling flags. Clearly English lines are unaffected.
- Protected spans are computed once per paragraph instead of once per match. The
  contract test with a paragraph over LanguageTool's limit fell from 18.8 s to
  5.2 s.
- **Restart deadlock fixed.** When LanguageTool died with all 8 request slots
  busy, the restart's warm-up checks waited for a slot that never came free, and
  every check hung for 5 minutes. Slots are now released first, and a stuck
  request fails after 60 s. Killing the JVM under 10 parallel checks: all 10
  succeed in about 6.5 s.
- **AI replies cut off by the token limit**, or with one malformed entry, keep
  the suggestions that arrived whole. The entire reply used to be discarded.
  Tested with made-up replies only, not with a model.
- Two short statements joined by a comma ("I was tired, I went to bed early.")
  are flagged, except in casual writing. LanguageTool's serial-comma suggestion
  is off: "apples, pears and grapes" is correct.
- "Repeated across paragraphs" gave a wrong end position unless the word first
  appeared in the opening paragraph. Found by 250 random edits, undos and pastes,
  where cached and fresh results otherwise always matched.
- Stress probe: 20 cold 1,000-word checks p50 54 ms, p95 91 ms; 60 parallel
  checks all succeed, slowest 566 ms; 1,500 documents took memory from 117 MB to
  168 MB.
- LanguageTool runs with `TCP_NODELAY`. Kept-alive requests on Linux waited about
  40 ms without it; the median fell from about 48 ms to 15–19 ms.

Engine suite: 45 files / 480 tests pass.

- Modern words ("omg", "sudoku", "ebook", "ensuite", "agentic", "covid", "ok",
  "the rebrand") are no longer flagged. 37 ordinary messages, US and UK: 0 flags.
- 24 more usage rules ("the France", "waiting you", "please advice me", "a five
  years old child") and better first choices for LanguageTool's grammar fixes
  ("They was" offers "were", "to he" offers "to him"). On 114 fresh learner
  mistakes, unflagged ones fell from 37 to 15; that list chose the rules, so it
  is not an accuracy measure. The rules flag nothing in 1.1 million words of
  README text, and the frozen v2 numbers are unchanged.
- Every offered fix was applied to about 180 faulty sentences and the results
  read. Nine more rules repair the ones that came out half-corrected ("The
  furniture are", "am living here for two years", "Him and I are friends").
- A second set of 105 fresh learner mistakes (prepositions, homophones, word
  order) led to 42 more rules; unflagged ones fell from 65 to 17. Clean probes:
  1 optional style note in 481 words of edited prose, and the rules flag one
  phrase in 1.1 million words of README text, a real mistake ("insist to do").
- Everyday sentences: "ten pounds is too much", "2 tbsp", "1 tsp" and "25-30
  minutes" are no longer flagged. Engine tests 740; frozen v2 unchanged (rules
  98.3/49.6/65.9, rules-lt 90.8/84.6/87.6, 0 errors).
- "Rose 12% year on year" and "lasagne" are no longer flagged; "year on year
  growth" still is.
- "Inconsistent capitalisation" flagged any word used both as a title and as an
  ordinary word ("The Board met ... every board member"). It now needs a form
  with a capital inside the word, such as "GitHub".
- "Repeated across paragraphs" needs three paragraphs using the word within 200
  characters, and never a name; a letter about a contract may say "contract".
  "Tense shift" needs a present verb that continues a run of past actions.
  Frozen v2: rules 100.0/49.6/66.3, rules-lt 91.7/84.6/88.0, clean false flags
  0.0% and 2.4%, 0 errors.
- 27 usage rules for native-speaker slips: past/passed, brake/break, hole/whole,
  bored/board, pored/poured, lie/lay, "on accident", "ain't got no". Of a
  90-sentence probe 5 stay unflagged, 30 before; the rules were chosen from that
  probe, so this is not an accuracy measure. No flags in 1.1 million words of
  README text.
- 12 punctuation rules: possessives ("womens team", "todays weather", "my mums
  car"), "Yes I agree", "Dear Tom I", misplaced commas around but/so/that,
  ", however" splices, questions with a full stop. LanguageTool fixes that only
  moved a space ("women steam") are gone, and "Although it was late we kept
  talking" is no longer called a fragment. Of a 65-sentence probe 29 stay
  unflagged, 40 before; several of those are matters of style. Frozen v2: rules
  100.0/51.3/67.8, rules-lt 91.7/84.6/88.0, clean false flags 0.0% and 2.4%.
  Engine tests 846.
- 70 correct sentences written to fool those 39 rules drew 16 false flags ("My
  friends phone every day", "I lead a team that started last year"). The rules
  are tighter, none remain, and 15 of the sentences are clean controls. Engine
  tests 862.
- The same exercise on the 126 older rules (110 sentences) led to 4 fixes. Engine
  tests 866.
- "While we waited they left." is no longer called a sentence fragment (it has a
  main clause), and "Hi Anna and Tom," no longer gets a comma after the first
  name. Three clean controls added; engine tests 869.
- Missing-article rules for professions and people ("My father is engineer",
  "He is honest man"), a wider "good in <subject>" and "suggested me to stay";
  clean controls include "teacher of the year" and "student body". Engine tests 889. Offline checker: US/UK variant spelling goes first ("math" → "maths",
  "organize" → "organise", "jewellery" → "jewelry").
- "There's five people waiting" and "There is several shops" are corrected to
  "There are ..."; "There's ten minutes left", "five dollars" and "many a slip"
  are left alone. Engine tests 895; frozen v2 unchanged.
- Citations: numeric editions become ordinals ("2" → "2nd ed."); ISO dates
  print as "(2024, March 5)" in APA while in-text citations carry only the
  year in every style; 21 or more APA authors list the first 19, an ellipsis
  and the last; Chicago in-text citations with no author include the year.
  The error for an unknown citation style now lists Harvard too. Hyphenated
  given names keep both initials ("Picard, J.-L."), an author-less APA book
  keeps its edition, and an untitled one no longer repeats "Untitled". Engine
  tests 901; frozen v2 unchanged.
- `/explain` now rejects a malformed suggestion (missing message, title,
  replacements, a non-string replacement, bad offsets) with 400 instead of a
  500 from the explanation helpers. Engine tests 901.

## 2026-11-20 — bug-hunt hardening (huge pastes, LT OOM, observability)

Engine commits (branch `engine`, merged into `main` as `6d71a94`):
`91e5b2b` size-bounded LT requests, `f68d3a4` LT-death recovery +
exit-logging, `7eb08cd` request-failure logging, `d0d2bd4` LT pacing +
heap headroom, `85da0a2` eval docs.

**What was found by direct probing** (full detail in the UI repo's
`docs/TASKS.md` "Bug hunt 2026-11-20"):

1. **Huge-paste 500 (P1, fixed).** A single paragraph (or joined batch)
   over LanguageTool's 200k cap failed the whole check with HTTP 500.
   Now `src/utils/lt-chunk.ts` splits oversized paragraphs at sentence
   boundaries into ≤100k-char requests with exact offset mapping and
   bounded concurrency. Regression: contract e2e fails with 500 on the
   old code, passes after.
2. **LanguageTool OOM death (P1, fixed and proven).** Giant near-cap
   picky analyses exhausted the 512m JVM; the new exit log captured
   `java.lang.OutOfMemoryError: Java heap space` verbatim. Fixes:
   `-Xmx1024m`, request cap 100k, an 8-slot semaphore pacing every
   `/v2/check` to LT's own thread pool, one 250 ms backoff retry for
   transient 5xx. Verified live: the exact killing sequence leaves the
   same LT PID healthy at +60/+120/+180 s; the product envelope after a
   giant paste is small-check 17–47 ms.
3. **Silent failures (P2, fixed).** 500 responses and LT JVM exits were
   never logged; both now are (method + path + message; bodies are user
   text and never logged).
4. **Cold-start `/health` flicker (P2, fixed the same day).** The first
   `/health` calls after a cold boot briefly reported `ai:false` because
   the proxy's first response exceeded the probe's 1.5 s budget. New
   `src/ai/warmup.ts` performs that first slow probe in the background at
   boot (5 s budget, up to 12 attempts, skipped entirely when no key is
   configured). Honest by construction: `/health` still measures the
   proxy on every call — the warmup only opens the path first. Verified
   live: the first health response after a kickstart is now `ok/rules/ai`
   all true, and the log names the warmup ("Model proxy warm after 1
   probe(s)"). 5 unit tests; engine suite 38 files / 326 tests.

**Frozen held-out v2, baseline → final gate (0 upstream errors in every
quoted run):**

| Config           |    Baseline P/R/F1 |           Final P/R/F1 |    Clean flags |
| ---------------- | -----------------: | ---------------------: | -------------: |
| Local rules      | 98.2 / 47.9 / 64.4 |          **identical** |     0.0 → 0.0% |
| Rules + local LT | 90.7 / 83.8 / 87.1 |          **identical** |     2.4 → 2.4% |
| Full (Haiku 5.5) | 91.3 / 98.3 / 94.7 | **92.0 / 98.3 / 95.0** | 3.6 → **2.4%** |

Deterministic configs are byte-identical across all three runs (the fix
only touches >100k-char paths); the full pipeline moved inside the
documented model-noise band with precision up and clean flags down. Live
HTTP `/check` on the LaunchAgent: **P 92.0 / R 98.3 / F1 95.0, clean
flags 2.41%, p95 2.63 s, 0 HTTP errors** — identical to the 2026-11-19
record, confirming no accuracy regression from the hardening.

Engine suite: **37 files / 321 tests PASS**; build PASS. LaunchAgent
restarted with the hardened build; `/health` ok/rules/ai true. The final
confirmation eval after the double-clean gate returned the strongest
close of the day: **full P 92.0 / R 98.3 / F1 95.0, clean flags 2.4%,
0 upstream errors** (identical to the live HTTP record; precision up and
clean flags down versus the baseline, recall unchanged). A 30-minute
soak (1,180 checks) showed **no engine memory growth** (92 → 72 MB) and
LT releasing its giant-text heap (804 → 166 MB), 0 errors throughout; the
quick re-pass probe afterwards completed the 60-request concurrency
storm with zero failures. The former known cosmetic item — the ~10 s
cold-start `ai:false` flicker — is fixed by the boot warmup above and
verified gone; no known open engine items remain beyond the by-design
records.

## Baseline — 2026-11-18 morning (engine `5158845`, main `e4bcfc7`)

Fresh frozen held-out v2 run (all three configs, serialized, 0 upstream
failed attempts and 0 retries in each). This is today's starting point:

| Config                     | Precision | Recall |    F1 | Clean false flags |      p50 / p95 | Upstream errors |
| -------------------------- | --------: | -----: | ----: | ----------------: | -------------: | --------------: |
| Local rules                |     95.2% |  17.1% | 29.0% |              0.0% |       0 / 3 ms |               0 |
| Rules + local LanguageTool |     87.0% |  57.3% | 69.1% |              2.4% |      4 / 15 ms |               0 |
| Full pipeline (Haiku 5.5)  |     89.4% |  86.3% | 87.8% |              4.8% | 2516 / 3939 ms |               0 |

The rules and rules+LT rows are deterministic and match the 2026-11-17
final exactly. The full pipeline moved within model noise (2026-11-17:
P90.3/R87.2/F1 88.7, clean 3.6%, p95 4117 ms): the AI path is
nondeterministic, so per-run variation of about a point is expected.
The component `/check` p95 of 3939 ms is the eval's direct
pipeline measure on this host. Raw JSON:
`docs/engine/evals-history/heldout-v2-2026-11-18T*.json` (three files).

## 2026-11-18 — bug fix + four improvements (final)

Engine commits (in order): `938e4b8` tense guard, `a7ecbce` citation and
quote guard, `35a009c` run-on/fragment rules, `760e6b7` explain/stats
enrichments, `3843b55` contract teardown hardening. Merged into main as
`67160e2`; UI-side commit `7f8f2dd`.

**P1 bug fixed.** A real student flow (Fix all correctness) exposed the AI
path flagging clean bare-present sentences ("I receive the letter." →
"received") with no time evidence, so a fixed sentence was immediately
re-flagged. Fix: one boundary sentence in the shared prompt (tuning-set
discipline, `evals/tuning/tense-present.ts`, zero held-out overlap).

**Improvements shipped.** (1) Citation and quote guard — quoted material,
reference lists and mentioned-as-word tokens are never corrected, in all
three suggestion layers (local rules, shared LT policy + a document-level
filter at the absolute-offset assembly, and `analyzeWithAI`). (2) Three
precision-safe run-on/fragment rules (conjunctive-adverb splices without
the trailing comma, determiner/pronoun-subject copular splices,
subordinate-clause fragments, advisory) — deterministic held-out run-on
recall 1/9 → 2/9. (3) `/explain` gains additive `why` + `example`.
(4) `/check` stats gains additive `avgSentenceWords` + `gradeBand`.

Frozen held-out v2, morning baseline → final gate (same day, serialized,
0 upstream failed attempts and 0 retries in every quoted run):

| Config           |      Before P/R/F1 |           After P/R/F1 | Clean flags before → after |
| ---------------- | -----------------: | ---------------------: | -------------------------: |
| Rules            | 95.2 / 17.1 / 29.0 | **95.5 / 17.9 / 30.2** |                 0.0 → 0.0% |
| Rules + local LT | 87.0 / 57.3 / 69.1 | **87.2 / 58.1 / 69.7** |                 2.4 → 2.4% |
| Full (Haiku 5.5) | 89.4 / 86.3 / 87.8 | **90.9 / 85.5 / 88.1** |             4.8 → **2.4%** |

Full-pipeline runs after the changes ranged P 90.1–91.1 / R 85.5–87.2 /
F1 87.7–89.1 / clean 2.4–3.6%: precision consistently at-or-above baseline,
clean flags consistently halved, recall within the documented ±1-point
model noise band. The final gate's component `/check` p95 was 4253 ms
(model-bound; unchanged in kind). Direct production probes after each fix
confirmed the behaviors; the full-pipeline run-on/fragment category stays
AI-noisy (4–6/9 across the day's runs).

Engine suite: **31 files / 225 tests PASS**; build PASS. LaunchAgent
restarted with the final build; `/health` → ok/rules/ai true.

## Integration verification — 2026-11-17 (LANE 5)

The `engine` branch is merged into `quill-v2` (`git merge engine` = `53c8841`,
present in the verified tree `wt/integration-mac` @ `4600fca`). Verified in that
merged tree, all commands serialized through `.wt/heavy.sh`:

- `pnpm check`: **PASS** — typecheck + ESLint clean, **770 tests / 68 files**
  across the merged tree (up from the engine lane's 37 engine tests; the engine
  tests, contract tests, and real-offline-engine spell check all pass).
- Engine real-offline check test: **PASS** (`packages/core/engine/engine.test.ts`
  flags a real misspelling through the spell module, ~400 ms).
- `pnpm format:check` and the compliance guardrail: **PASS**.
- Both builds (extension + Mac webview) and the Rust checks: **PASS**.

The engine's "Needs owner" items below (contract sign-off, eval re-run when the
proxy is stable) are unchanged. Full integration matrix:
`docs/extension/INTEGRATION.md`.

## Before / after (this run)

"Before" is a fresh baseline measured on 2026-11-16 (160 eval items, old scoring).
"After" is the final 204-item suite (160 originals + 44 new clean controls) with the corrected
multi-occurrence scoring and all engine changes. See `docs/engine/EVALS.md` for the full report.

| Measurement                                       |                     Before |                                                         After | Target        |
| ------------------------------------------------- | -------------------------: | ------------------------------------------------------------: | ------------- |
| Engine tests (`pnpm --filter engine test`)        |        22 passed / 5 files |                                       **37 passed / 7 files** | green         |
| `tsc` build                                       |                         ok | **ok** (two strict errors found by the final build and fixed) | green         |
| `/rewrite` fast first content token (direct HTTP) |               1510–2839 ms |          **759 ms p50** (952 ms via perf-engine; p90 1086 ms) | <1 s          |
| `/check/fast`, brand-new 1,000 words              | 213 ms median / 308 ms p90 |                                **221 ms median / 243 ms p90** | <300 ms       |
| `/check/fast`, 1,000 words one word changed       |                      63 ms |                                                     **37 ms** | <300 ms       |
| `/check/fast`, unchanged (cache)                  |                     1.8 ms |                                                    **1.3 ms** | <300 ms       |
| Eval items                                        |                        160 |                               **204** (44 new clean controls) | more coverage |
| Haiku precision                                   |                      77.1% |                                  **77.0%** (essentially flat) | don't lower   |
| Haiku overall recall                              |                      93.8% |                                **100.0%** (incl. scoring fix) | raise         |
| Engagement recall (all models)                    |              78.6% (11/14) |               **14/14** (85.7% on the identical 160-item run) | raise         |
| Tweet recall (Haiku)                              |                      81.3% |              **100%** (same-run 51-item subset: 81.3% → 100%) | raise         |
| Haiku clean pass rate                             |            93.8% (old set) |                          **89.9%** on the harder 204-item set | keep high     |
| Opus precision / recall                           |              70.9% / 97.9% |                                            **70.8% / 100.0%** | —             |
| Hydrogen precision / recall                       |              71.7% / 93.8% |                                            **72.9% / 100.0%** | —             |

Notes on honesty:

- The 44 added clean texts are deliberately hard (slang, code spans, non-native phrasing); the
  clean pass rate drop reflects that harder denominator, not a regression on the old controls.
- The final eval run had **11 upstream errors** (model/proxy failures) spread across models;
  scores include those as misses. Re-run when the proxy is stable for a cleaner measurement.
- Tweet recall's same-run improvement uses the corrected scoring (any occurrence of a repeated
  phrase counts as found) plus new per-genre examples; precision on that subset rose
  61.9% → 72.7%.

## Checklist

- [x] **Rules checker**: LanguageTool 6.6 + deterministic style rules, now with a lean 8-thread
      cold path, top-3 warmup and optional visible-paragraph prioritisation (`visibleRange`).
- [x] **Whole-document context**: spelling-variant, name-capitalisation, tense-shift and
      cross-paragraph repetition checks (`src/rules/document-context.ts`), all conservative so clean
      prose is untouched.
- [x] **AI layer**: per-genre few-shot prompt examples (email, essay, tweet, Slack, cover letter),
      tighter-span and anti-jargon instructions, strict JSON + UTF-16 offset validation.
- [x] **Streaming**: `/rewrite` fast path starts from the first fast model to produce content
      (Haiku 5.5 and the existing `gemini-3.5-flash-lite` fallback race); SSE flushed with TCP_NODELAY.
      `best`/`think` still route only to Opus 5.5 / Hydrogen. Never Grok.
- [x] **Learning from feedback**: optional fingerprint/original/title/mute on `/stats/event`;
      repeated dismissals or "never show this again" mute a pattern, an accept unmutes it, and
      `/check` + `/check/fast` filter muted patterns out.
- [x] **Speed**: 8 LT batches and visible-first scheduling keep cold 1,000-word checks below the
      300 ms target, with a 243 ms p90 in the final direct measurement.
- [x] **Tests**: 37/37 across 7 files (contract, SSE/fallback, style rules, document context,
      prompts, text utils, stats), including new speed and learning tests.
- [x] **Background service**: `local.quill.engine` LaunchAgent, restarted with the final build;
      `/health` → `{"ok":true,"version":"0.1.0","rules":true,"ai":true}`.

## Not done / known limitations

- `/check` (rules + AI) is still around 3.9–4.6 s, at the contract's 4 s target, because it is
  model-bound. Underlines come from `/check/fast`, so typing is unaffected.
- Clean-pass rate on the new hard negative controls is 89.9%: the fast model still occasionally
  offers optional stylistic tweaks on already-correct casual/slang text.
- The 11 upstream errors in the final eval make per-model p95 noisy (up to 12.8 s).

## Needs owner

- Sign off on the frozen contract wording for the route-specific `/rewrite` fast fallback race
  (details in `docs/engine/REQUESTS.md`). No response/request field changed; all additions are
  optional.
- Re-run the eval when CLIProxyAPI is stable to confirm the 11 upstream errors were transient.

## 2026-11-17 — accuracy + speed lanes merged

- **Accuracy (`8a8c718`):** eval corpus 204 → 274 items (spelling, agreement,
  punctuation, word choice, clarity, tone, student essays, clean negatives).
  Deterministic offline before/after on the same corpus: P 93.6 → 100%,
  R 65.4 → 100%, F1 77.0 → 100%, clean 96.7 → 100%; correctness recall
  30.9 → 100%, tweet recall 37.5 → 100%. **These are SIMULATED/local-rule
  numbers, not a full-pipeline AI measurement**; see `docs/engine/EVALS.md`.
  A 40-item live-Haiku sanity subset also passed with zero errors.
- **Speed (`bb37fb8`):** median cold short 6.4 → 2.7 ms; 2k 20.7 → 19.0 ms;
  10k 205.7 → 128.7 ms; warm 10k 6.7 → 1.0 ms; paragraph edit 17.2 → 14.3 ms
  (target < 150 ms). Bounded LRU + in-flight cache, health gate, content-hash
  paragraph diff, abortable checks. Table in `docs/engine/PERF.md`.
- **Routing:** fast = `claude-haiku-5-5`, hard rewrites = `claude-opus-5-5`;
  Grok is rejected at the client boundary. Key remains runtime-only.
- Merged into `engine` (`613e2b7`) and into `quill-v2` via `git merge engine`.
  Engine build + 13 test files / 81 tests pass.
- **Needs owner:** full-pipeline eval needs a stable proxy/LanguageTool and a
  longer serial slot; the shared LT on 8731 was unresponsive after a timed-out
  run. Add an engine-scoped vitest config so root `pnpm test` covers it.

### Held-out generalisation check (2026-11-17, engine commit `4532847`)

Added 36 unseen items (`packages/engine/evals/heldout.ts`: 20 mistakes in fresh
sentences, 16 clean near-miss prose) and a scoring test. The honest local-rule
result went from **80% recall / 100% precision / 100% clean pass** to **95% /
100% / 100%** after adding general spelling handling for `intrested`,
`beleive` and `loosing`. One miss (`Your using`) is deliberately left open and
recorded: a broad `your + -ing` rule would over-flag correct phrases like
"your building". This confirms the corpus-matched 100% headline is not a
real-world guarantee; the held-out number is the trustworthy one. Engine build

- 14 test files / 85 tests pass.

### Frozen held-out v2 — the number to quote (2026-11-17, engine `5c9dba3`)

A fresh 200-item frozen set (`packages/engine/evals/heldout-v2/`: 120 labelled
mistakes, 80 clean near-misses, exact offsets, hash/version freeze test) was
scored under three configs. This supersedes all earlier corpus-matched figures.

| Config                        | Precision |    Recall |        F1 | Clean false flags | Offset validity |      p50 / p95 |
| ----------------------------- | --------: | --------: | --------: | ----------------: | --------------: | -------------: |
| Local rules                   |     91.7% |      9.4% |     17.1% |              0.0% |            100% |       0 / 0 ms |
| Rules + local LanguageTool    |     84.8% |     57.3% |     68.4% |              4.8% |            100% |      4 / 12 ms |
| **Full pipeline (Haiku 5.5)** | **87.6%** | **84.6%** | **86.1%** |              6.0% |            100% | 2673 / 4542 ms |

Meaning: with the full local pipeline ~85 of every 100 labelled mistakes are
caught, ~12 of every 100 suggestions are false alarms, and ~6 in 100 clean
near-miss sentences get at least one unwanted flag; offsets are always valid.
The fast local rules alone are narrow (9.4% recall) but never flag clean text.
Weak full-pipeline categories: run-on fragments (R44%), capitalization (R70%),
clarity/wordiness (R67%), spelling (R75%).

A 15-rule wordiness expansion developed on the separate tuning set passed its
tuning precision gate but **raised clean false flags on the frozen set**
(0→1.2% rules, 4.8→7.2% full), so it was fully reverted per the
precision-beats-recall rule; recorded as a negative result in
`packages/engine/evals/tuning/README.md`. Opus 5.5 was not used (no hard-rewrite
path here) and Grok 4.20 was never allowed. Engine build + 88 tests pass.
Markdown and JSON history: `docs/engine/EVALS.md`,
`docs/engine/evals-history/`.

**Needs owner:** nothing blocks the quoted number. Optional: re-run
`--config=all` on a quieter machine for tighter latency figures, and decide
whether the 6% clean false-flag rate is acceptable for release.

### AI-written signal + precision-first accuracy (2026-11-17, engine `d2afebe`)

Added a local, deterministic `detectAiWriting(text)` to the engine: low /
medium / high label, 0–1 likelihood, named evidence and the exact disclaimer
"Heuristic only — not proof of AI authorship." It is an additive optional
`aiWriting` field on `/check` and `/check/fast`; no required field changed, no
new endpoint, no model/network. See `docs/engine/AI_DETECTION.md`.

Accuracy work used only fresh `evals/tuning/` items; no held-out text was copied
(verified: zero exact overlaps). Twelve narrow rules were kept: seven exact
misspellings, four closed-list proper-noun capitalization rules, one narrow
comma-splice. All passed the tuning precision gate (zero clean near-miss flags).

Frozen v2 before → after (final):

| Config       |        Precision |          Recall |               F1 | Clean flags |
| ------------ | ---------------: | --------------: | ---------------: | ----------: |
| Rules        | 91.7 → **95.2%** | 9.4 → **17.1%** | 17.1 → **29.0%** |  0 → **0%** |
| Rules+LT     |            84.8% |           57.3% |            68.4% |        4.8% |
| Full (Haiku) | 87.6 → **88.3%** |    84.6 → 83.8% |     86.1 → 86.0% |  6 → **6%** |

Spelling recall 75 → **100%**, capitalization 70 → **80%**, articles 80 →
**90%**. The 0.8 pp full-recall dip comes from one item that moved between
AI/LT merge variants; precision and clean-flag rate did not regress, so the
fix stays. Weakest remaining full-pipeline category: run-on fragments (R44%).
Engine build + 19 test files / 158 tests pass.

### Final iteration (engine `41e5558`)

Four additional tense rules from a fresh tuning set (`evals/tuning/tense.ts`,
zero clean flags) improved the frozen v2 full pipeline again:

| Config               |         P |         R |        F1 | Clean flags |
| -------------------- | --------: | --------: | --------: | ----------: |
| Rules                |     95.2% |     17.1% |     29.0% |        0.0% |
| Rules+LT             |     84.8% |     57.3% |     68.4% |        4.8% |
| **Full (Haiku 5.5)** | **88.5%** | **85.5%** | **87.0%** |    **4.8%** |

This is the best honest result: precision, recall and clean-flag rate all
improved versus the previous run (P88.3/R83.8/F1 86.0/6.0%). Run-on fragments
R44→56%, apostrophes 90→100%, punctuation 70→80%; spelling and agreement stay
at 100%. Engine build + 20 test files / 160 tests pass. A 100% claim is not
honest: the AI path is nondeterministic, language is open-ended, and the
frozen set is intentionally hard.

## 2026-11-17 — serial precision-first continuation

Fresh frozen v2 baseline → final (P/R/F1): rules 95.2/17.1/29.0 → unchanged;
rules+LT 84.8/57.3/68.4 → **87.0/57.3/69.1**; full Haiku 5.5
88.6/86.3/87.4 → **90.3/87.2/88.7**. Clean flags: 0→0%, 4.8→2.4%,
6.0→3.6%. Full component-pipeline p95: 4989→4117 ms, still above 4 s.
Zero upstream failed attempts, retries and exhausted requests in both quoted
full runs; offsets 100% valid. Actual frozen denominator: 117 labelled
mistakes and 83 clean items. Run-on/fragment recall remains 5/9 (55.6%).

Changes: bounded eval retries with honest error counting; unavailable LT fails
the config; narrow copular splice rule from fresh tuning; original precision
prompt plus fresh boundary examples and locally computed tone; shared
production/eval LT filtering for protected code/URLs, optional comma/slang
advice and established technical terms. A larger prompt compression was
rejected for losing 1.7 recall points. All intermediate results are retained.

Final combined hard negatives: **43/44 clean (97.7%)**, one flag, zero errors
or retries. Passes ≥95%. The raw pre-filter diagnostic was 36/44, but it
bypassed production's old allowlist; do not call that a pure production gain.

Engine suite: **25 files / 191 tests PASS**; build PASS. LaunchAgent restarted
gracefully; new PID 83195 and `/health` has ok/rules/ai true. The separate
200-item HTTP evaluation and main UI gate are recorded in the final handoff
below. Full methodology and before/after table: `docs/engine/CONTINUATION.md`;
raw JSON: `docs/engine/evals-history/continuation-*.json`.

### Final real HTTP gate

After draining LT stdout, all **200/200 `/check` requests completed**. On the
same frozen texts, with default goals and the existing configured fast route:
**P90.6/R90.6/F1 90.6**, clean flags **2.4%**, offset validity **100%**,
**p95 3322 ms**, **zero HTTP errors**. The service still returned
`{"ok":true,"version":"0.1.0","rules":true,"ai":true}` after the workload.
The four-second HTTP target passes in this run. No model race or deadline
truncation was added. Normal route fallback remains unchanged; the HTTP
response does not identify fallback use, unlike the pinned Haiku benchmark.

The component row (Haiku-only, 4117 ms) and HTTP row (configured fast route,
3322 ms) are distinct measurements and must not be substituted for each other.
The pinned benchmark reported zero upstream failures/retries; the HTTP route
reports zero HTTP errors but cannot expose model failures hidden by its
existing graceful fallback. Raw final HTTP data: `continuation-http.json`.

Final engine gate: **25 files / 191 tests PASS**, TypeScript build PASS.
The remaining owner-only items are `/rewrite` fast-fallback wording sign-off,
macOS Accessibility permission, logged-in site checks, and signing/notarization.
Run-on/fragment held-out recall remains 55.6%; this work does not establish a
held-out improvement in that category.

**Connection and cancellation fixes (2026-12-26).** Three faults in `server.ts`,
each with a test that failed before: (1) after a body over 2 MB was refused, a
later request reusing that keep-alive connection hung without a reply; the rest
of the body is now read and thrown away. (2) A check superseded by a newer one
for the same `documentId` was left unanswered if its rules had already finished;
its connection is now closed, as it already was in the other case. (3) Finished
document ids were never forgotten (the listener waited for an event named
"aborted"; the real name is "abort").

**Requests from websites are refused (2026-12-26).** CORS only hid the reply:
any page open in the browser could still make the engine run rewrites on the
user's model quota or write to their stats. A request whose `Origin` is not a
browser extension or localhost now gets 403. Requests with no `Origin` (curl,
scripts) work as before. The real-engine browser suite gives the same result as
before the change: 184 passed, and the 10 tests that need a model failed.

**LanguageTool no longer outlives the engine (2026-12-26).** Stopping the engine
while it was starting, or starting it when its port was taken, left the Java
process running. Every exit now stops it, open rewrite streams no longer delay a
shutdown, and a LanguageTool killed during startup is reported at once instead
of after 25 s. Stopping a live engine 0.3, 2 and 14 s after launch took 0.1 to
0.4 s and left nothing behind.

**AI replies handled more safely (2026-12-26).** Found by reading the code and
reproduced with made-up model replies (`tests/ai-replies.test.ts`). No model was
available, so the effect on real accuracy is not measured.

- Fast rewrites were cut off 8 s after they started, however well they were
  going. The limit now covers only the wait for the first word.
- A rewrite or reply that hits the token limit is reported as an error instead
  of being offered as complete, and the limit grows with the length of the text
  (up to 16,000 tokens).
- An empty reply from the primary model now goes to the fallback model.
- "form" no longer matches inside "information", and a fix that would double the
  neighbouring word ("your" to "you're building" before "building") is dropped.
- When the 12 s limit cuts a check short, the suggestions that arrived whole are
  kept, but not cached.
- In texts over 14,000 characters the model sees whole sentences only. Text after
  that point is still checked by the rules alone.
- The first-word limits configured for "best" (12 s) and "think" (20 s) were
  never applied, so a stalled model could hold a rewrite for minutes. They now
  are, and the fallback model gets 20 s before the request ends in an error.

**Intended spelling first (2026-12-26).** On a list of 234 common misspellings,
214 already got the right word as the first suggestion. For 14 of the others
("wich" offered "with", "theif" offered "their") a small table now puts the
intended word first. The list was used to choose them, so it is not a measure of
accuracy. Frozen v2 is unchanged: rules 98.3/48.7/65.1 with no clean false
flags, rules+LT 90.8/84.6/87.6 with 2.4%.

**Weekly word count no longer inflated (2026-12-26).** Every pause while typing
counted the paragraph again, so "I went", "I went to", ... added up. Only the
latest version of a paragraph now counts. The engine remembers the last 300 in
memory, so a paragraph edited after a restart counts twice that day. Totals
already saved are not corrected. A database error while saving stats is logged
and no longer fails the check.

**Citations corrected (2026-12-26).** Checked against the APA 7, MLA 9, Chicago
17 and Harvard rules from memory, not against a published guide.

- In-text references name every author the style asks for: "(Doe & Smith,
  2026)" in APA, "(Doe et al.)" in MLA. Before, only the first was named. Eight
  assertions in `citation.test.ts` and `contract.test.ts` expected the wrong
  form and were corrected.
- An organisation is one author: "World Health Organization", not
  "Organization, W. H.". Particles stay with the family name ("van Beethoven").
- APA puts the edition after the title, MLA includes it, and Chicago inverts
  only the first author and shows a web page's publication date.

**Originality** now matches copies that use curly apostrophes, accented letters
or a different accent encoding. Documents scanned before this keep their old
index, so passages with those characters match again only after a new scan.

**Thirteen more usage rules (2026-12-26).** Questions that end in a full stop,
"discuss about", "married with a doctor", "has 20 years old", "there is many",
"one of my friend", "arrived to London", "although ..., but", "when I will
arrive", "hisself", "Lets go", "your right about" and "interested on". Written
from a probe of common learner mistakes, so their hits on it are not a measure
of accuracy. They flag nothing in the 1.1 million words of README and
documentation text on this machine, nor in the clean tuning sentences. Frozen v2
rules: 98.3/49.6/65.9 (recall was 48.7), no clean false flags; rules+LT
unchanged at 90.8/84.6/87.6, 2.4%.

**Four more, and one widened (2026-12-26).** "Me and my friend goes", "we are
five in my family", "she asked where are you going.", "quizes"/"publically",
and "suggest you/her to go". No hits in 1,115,705 words of README and
documentation text; frozen v2 scores did not move. Still unflagged from the
learner probe: "I am boring in class" and "I would like going there now", which
are both valid English in some contexts.
