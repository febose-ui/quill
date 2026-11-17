/**
 * Pure scoring harness for the frozen held-out v2 set.
 *
 * This module has NO dependency on LanguageTool, the AI seam, the network, or
 * the engine pipeline. It scores whatever `Suggestion[]` a caller supplies via
 * `scoreItems`, so it can be unit-tested in isolation with a trivial suggestFn.
 *
 * Scoring rules (mirrors evals/run-evals.ts, adapted to the V2Item format):
 *  - A returned suggestion is a TRUE POSITIVE for an expected error when their
 *    character spans overlap (`aStart < bEnd && bStart < aEnd`).
 *  - Each expected error and each suggestion is consumed at most once.
 *  - A suggestion that overlaps no expected error is a FALSE POSITIVE.
 *  - A clean item has no expected errors, so every suggestion on it is a FP.
 *  - Offset validity: text.slice(start, end) must equal suggestion.original.
 */
import { performance } from "node:perf_hooks";
import type { Suggestion } from "../../src/types.js";
import type { V2Category, V2Item } from "./types.js";

/** All V2 categories, in a stable order used by the report tables. */
export const V2_CATEGORIES: readonly V2Category[] = [
  "spelling",
  "grammar_agreement",
  "tense",
  "punctuation",
  "apostrophes",
  "homophones",
  "articles",
  "word_choice",
  "runon_fragment",
  "capitalization",
  "clarity_wordiness",
] as const;

/**
 * A caller-supplied checker. It receives the whole item (so it can read text,
 * register, language) and returns engine Suggestions. May be sync or async;
 * `scoreItems` awaits it. Throw to record a per-item error (scored as no flags).
 */
export type SuggestFn = (item: V2Item) => Suggestion[] | Promise<Suggestion[]>;

export interface MissedError {
  start: number;
  end: number;
  wrong: string;
  category: V2Category;
}

export interface ItemScore {
  id: string;
  clean: boolean;
  /** Present only for non-clean items (first error's category). */
  category?: V2Category;
  tp: number;
  fp: number;
  fn: number;
  latencyMs: number;
  returnedCount: number;
  invalidOffsets: number;
  missedErrors: MissedError[];
  extraOriginals: string[];
  /** Set when suggestFn threw for this item. */
  error?: string;
}

export interface MetricBlock {
  /** Number of items contributing to this block. */
  items: number;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface ConfigScore {
  /** Config label, e.g. "rules", "rules-lt", "full". */
  config: string;
  /** Model label (only meaningful for "full"). */
  model: string;
  itemCount: number;
  overall: MetricBlock;
  byCategory: Record<V2Category, MetricBlock>;
  /** Percentage of returned suggestions whose slice matched `original`. */
  offsetValidityPct: number;
  totalSuggestions: number;
  invalidOffsets: number;
  /** Clean-item false-flag statistics. */
  cleanItems: number;
  cleanFlagged: number;
  /** cleanFlagged / cleanItems, as a percentage. */
  falseFlagRatePct: number;
  /** Total false positives across clean items. */
  cleanFalsePositives: number;
  /** Per-item latency percentiles, milliseconds. */
  p50Ms: number;
  p95Ms: number;
  meanMs: number;
  /** Number of items for which suggestFn threw. */
  errors: number;
  itemScores: ItemScore[];
}

function spansOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function safeDiv(num: number, den: number, emptyValue = 1): number {
  return den > 0 ? num / den : emptyValue;
}

function metricBlock(items: number, tp: number, fp: number, fn: number): MetricBlock {
  const precision = safeDiv(tp, tp + fp);
  const recall = safeDiv(tp, tp + fn);
  const f1 =
    precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { items, tp, fp, fn, precision, recall, f1 };
}

/**
 * Nearest-rank percentile on an ascending, already-sorted numeric array.
 * Returns 0 for an empty set.
 */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function scoreOne(
  item: V2Item,
  suggestions: readonly Suggestion[],
  latencyMs: number,
  error?: string,
): ItemScore {
  let invalidOffsets = 0;
  for (const s of suggestions) {
    if (item.text.slice(s.start, s.end) !== s.original) invalidOffsets++;
  }

  const expected = item.errors;
  const matchedErrors = new Set<number>();
  const matchedSuggestions = new Set<number>();

  for (let ei = 0; ei < expected.length; ei++) {
    const err = expected[ei];
    for (let si = 0; si < suggestions.length; si++) {
      const s = suggestions[si];
      if (spansOverlap(err.start, err.end, s.start, s.end)) {
        matchedErrors.add(ei);
        matchedSuggestions.add(si);
      }
    }
  }

  const tp = matchedErrors.size;
  const fn = expected.length - tp;
  const fp = suggestions.length - matchedSuggestions.size;

  const missedErrors: MissedError[] = expected
    .filter((_, idx) => !matchedErrors.has(idx))
    .map((e) => ({ start: e.start, end: e.end, wrong: e.wrong, category: e.category }));
  const extraOriginals = suggestions
    .filter((_, idx) => !matchedSuggestions.has(idx))
    .map((s) => s.original);

  return {
    id: item.id,
    clean: item.clean,
    ...(item.category ? { category: item.category } : {}),
    tp,
    fp,
    fn,
    latencyMs,
    returnedCount: suggestions.length,
    invalidOffsets,
    missedErrors,
    extraOriginals,
    ...(error ? { error } : {}),
  };
}

/**
 * Score every item with the supplied checker and return per-item plus aggregate
 * metrics. This is the only scoring entry point; the CLI builds different
 * `suggestFn` closures for the rules / rules-lt / full configs.
 */
export async function scoreItems(
  items: readonly V2Item[],
  suggestFn: SuggestFn,
  config = "custom",
  model = "n/a",
): Promise<ConfigScore> {
  const scores: ItemScore[] = new Array(items.length);

  for (let i = 0; i < items.length; i++) {
    if (i % 20 === 0) console.log(`[${config}] scoring ${i}/${items.length}`);
    const item = items[i];
    const t0 = performance.now();
    try {
      const returned = await suggestFn(item);
      scores[i] = scoreOne(item, returned ?? [], performance.now() - t0);
    } catch (err) {
      scores[i] = scoreOne(
        item,
        [],
        performance.now() - t0,
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let totalSuggestions = 0;
  let invalidOffsets = 0;
  let errors = 0;
  for (const s of scores) {
    tp += s.tp;
    fp += s.fp;
    fn += s.fn;
    totalSuggestions += s.returnedCount;
    invalidOffsets += s.invalidOffsets;
    if (s.error) errors++;
  }

  const byCategory = {} as Record<V2Category, MetricBlock>;
  for (const c of V2_CATEGORIES) {
    const inCat = scores.filter((s) => s.category === c);
    byCategory[c] = metricBlock(
      inCat.length,
      inCat.reduce((a, s) => a + s.tp, 0),
      inCat.reduce((a, s) => a + s.fp, 0),
      inCat.reduce((a, s) => a + s.fn, 0),
    );
  }

  const cleanScores = scores.filter((s) => s.clean);
  const cleanItems = cleanScores.length;
  const cleanFlagged = cleanScores.filter((s) => s.returnedCount >= 1).length;
  const cleanFalsePositives = cleanScores.reduce((a, s) => a + s.fp, 0);

  const latencies = scores.map((s) => s.latencyMs).sort((a, b) => a - b);

  return {
    config,
    model,
    itemCount: items.length,
    overall: metricBlock(items.length, tp, fp, fn),
    byCategory,
    offsetValidityPct:
      totalSuggestions > 0
        ? ((totalSuggestions - invalidOffsets) / totalSuggestions) * 100
        : 100,
    totalSuggestions,
    invalidOffsets,
    cleanItems,
    cleanFlagged,
    falseFlagRatePct: cleanItems > 0 ? (cleanFlagged / cleanItems) * 100 : 0,
    cleanFalsePositives,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    meanMs:
      latencies.length > 0
        ? latencies.reduce((a, b) => a + b, 0) / latencies.length
        : 0,
    errors,
    itemScores: scores,
  };
}
