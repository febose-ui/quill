# Engine speed — before / after (LANE 2)

Scope: the rules-only `/check/fast` path that produces editor underlines. The
frozen `docs/CONTRACT.md` is unchanged; every request addition below is
**optional** and old clients keep the existing behaviour.

Measurement date: 2026-11-17. Harness: `packages/engine/scripts/bench.ts`
(run with `npx tsx scripts/bench.ts --iters 5 --lt-url http://127.0.0.1:8741`).
"Before" is a frozen copy of the pre-change source at the same commit; both
runs used the identical harness, workload and a dedicated local LanguageTool
6.6 instance pinned to `en-US` (auto-detection OOM'd the Java heap under the
8-way cold batch). All figures below are **medians of 5** unless noted.

## Before / after (live LanguageTool 6.6)

| Scenario | Before (median) | After (median) | Change |
|---|---:|---:|---:|
| cold, short (~30 words) | 6.4 ms | **2.7 ms** | −58% |
| cold, 2,000 words | 20.7 ms | **19.0 ms** | ~flat (p90 335→59 ms) |
| cold, 10,000 words | 205.7 ms | **128.7 ms** | −37% |
| warm unchanged, short | 0.1 ms | **0.0 ms** | — |
| warm unchanged, 2,000 words | 1.7 ms | **0.4 ms** | −76% |
| warm unchanged, 10,000 words | 6.7 ms | **1.0 ms** | −85% |
| one-paragraph edit, short | 17.9 ms | **5.9 ms** | −67% |
| one-paragraph edit, 2,000 words | 12.2 ms | **8.4 ms** | −31% |
| one-paragraph edit, 10,000 words | 17.2 ms | **14.3 ms** | −17% |

The warm-cache win grows with document size because the new style cache skips
the full-text regex / document-context pass; the incremental path keeps the
edit cost proportional to the one changed paragraph plus style recomputation.

## Time to first underline

| Measurement | Before | After | Target |
|---|---:|---:|---:|
| one-paragraph edit → first underline (10k doc) | 17.2 ms | **14.3 ms** | < 150 ms ✅ |
| visibleRange cold 10k doc (core) | 20.9 ms | **16.1 ms** | — |
| visibleRange cold 10k doc (HTTP `/check/fast`) | 15.1 ms | **6.8 ms** | — |
| full 10k doc (HTTP `/check/fast`, warm checker) | 15.2 ms | **3.2 ms** | — |

A paragraph edit lands the first underline in ~6–15 ms against a real LT,
comfortably inside the 150 ms target. The HTTP numbers use an already-warmed
checker (as in a real typing session); the core numbers are cold.

## Memory

| Measurement | Before | After |
|---|---:|---:|
| heapUsed delta for a 10k-word check | 2.99 MB | **2.71 MB** |
| RSS delta | −9.31 MB | **+1.14 MB** |
| heapUsed after | 28.12 MB | **26.89 MB** |

RSS deltas are dominated by GC timing and are noisy; the stable signal is that
the added caches are bounded (paragraph ≤3000, document ≤200, style ≤200,
incremental snapshots ≤128) and do not grow the 10k-word working set.

## Design

### Incremental re-checking of changed paragraphs
`src/utils/incremental-check.ts` provides `diffParagraphs()` and a bounded
`IncrementalTracker`. Diffs are computed on **paragraph content hashes as a
multiset**, so inserting, deleting, reordering or duplicating a paragraph does
not mark unchanged text as changed. The additive optional `documentId` request
field keys a per-document snapshot. The engine computes the changed set, and
the baseline is only committed after a check completes successfully and was
not cancelled — a stale request can never mark un-checked text as "seen".

The existing content-addressed `paraCache` remains the source of truth for
computed suggestions and is shared across documents; the tracker makes the
changed set explicit, drives the `visibleRange` decision off *genuinely new*
paragraphs, and makes commit cancellation-safe.

### Caching
- Paragraph cache (existing): `lang:sha256(paragraphText)` → relative suggestions.
- Document cache: now keyed by text **plus language, goals and dictionary**.
  The previous key (`lang:sha256(text)`) returned stale style suggestions when
  a client changed goals without changing text — fixed with a regression test.
- Style cache (new): style-rule output is pure for `(text, goals, dictionary)`
  and is cached next to the LT result, so a warm unchanged check skips every
  regex / document-context pass. This is the dominant local cost on long docs.
- `HealthGate` (new, in `src/utils/perf-cache.ts`): memoises the LT health
  verdict for 1.5 s and dedupes concurrent probes, removing a `/v2/languages`
  round-trip from every check.

### Cancellation of stale checks
`POST /check/fast` and `POST /check` now create an `AbortController` via
`beginCheck()`. It aborts when (a) the client disconnects, or (b) a newer check
with the same `documentId` arrives. The signal flows into
`RulesChecker.check()` and down to every LanguageTool fetch; an abort is never
retried. Aborted checks write no caches or incremental baseline and their late
results are discarded (the response socket is closed rather than returning
stale underlines).

### visibleRange preserved
The additive `visibleRange` behaviour from `docs/engine/REQUESTS.md` is intact
and is used by the incremental path: on a cold long document the visible
paragraph (plus neighbours) is checked first and returned immediately, the
rest are warmed in the background. The threshold now uses the incremental
changed-paragraph count.

## Verification

- `tsc -p tsconfig.json`: passes.
- Engine vitest suite: passes (see final run output in the commit message).
- New regression tests:
  - `tests/speed-incremental.test.ts` — content-hash diff (insert/reorder/
    duplicate), cancellation-safe baseline, LRU eviction, stale-check
    cancellation, additive field forwarding and validation.
  - `tests/speed-caching.test.ts` — one LT call per changed paragraph on an
    edit, zero LT calls on a warm hit, and goals-sensitive cache keys.
  - `tests/perf-cache.test.ts` — LRU eviction, in-flight dedupe, health TTL.

## Honesty / limitations

- "Before" was captured from a frozen copy of the pre-change source at the
  same commit, using the identical harness and workload.
- If the shared LanguageTool on 127.0.0.1:8731 is unavailable under parallel
  lane load, the harness falls back to a deterministic in-process fake and
  labels output `SIMULATED`; those numbers are not comparable to live ones.
  A dedicated local LT 6.6 instance on 127.0.0.1:8741 was used for live runs.
- Memory deltas are best-effort (`heapUsed`/`rss` around one 10k-word check);
  they are noisy without forced GC and are reported as observed, not as a
  strict allocation profile.

## Needs owner

- No contract change is requested. `documentId` is additive and optional;
  the extension lane may opt in to get stale-check cancellation and explicit
  incremental diffs. Existing clients need no change.
