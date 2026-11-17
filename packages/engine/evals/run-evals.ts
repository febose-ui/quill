import fs from "node:fs";
import path from "node:path";
import { analyzeWithAI } from "../src/ai/analyzer.js";
import { mergeAndRankSuggestions } from "../src/engine/merge.js";
import { RulesChecker } from "../src/rules/languagetool.js";
import { runStyleRules } from "../src/rules/style-rules.js";
import type { Category, Suggestion } from "../src/types.js";
import { EVAL_DATASET, type EvalGenre, type EvalItem } from "./dataset.js";

const DEFAULT_MODELS = [
  "claude-haiku-5-5",
  "claude-opus-5-5",
  "gemini-4-hydrogen-xhigh",
];

type ItemScore = {
  id: string;
  genre: EvalGenre;
  model: string;
  latencyMs: number;
  tp: number;
  fp: number;
  fn: number;
  invalidOffsets: number;
  returnedCount: number;
  missedTargets: Array<{ target: string; category?: Category }>;
  extraOriginals: string[];
  error?: string;
};

type ModelSummary = {
  model: string;
  items: number;
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  offsetValidityPct: number;
  cleanPassRatePct: number;
  p50Ms: number;
  p95Ms: number;
  meanMs: number;
  errors: number;
  byGenre: Record<
    EvalGenre,
    { precision: number; recall: number; f1: number; p50Ms: number; count: number }
  >;
  byCategoryRecall: Record<Category, { matched: number; total: number; recall: number }>;
  sampleMisses: Array<{ id: string; text: string; missed: string[]; extra: string[] }>;
};

function parseArgs() {
  const args = process.argv.slice(2);
  let limit = EVAL_DATASET.length;
  let concurrency = 6;
  let models = DEFAULT_MODELS;
  let outMd = "";
  let outJson = "";
  let genre = "";
  let offline = false;
  let noLt = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--limit" && args[i + 1]) {
      limit = Number(args[++i]);
    } else if (a === "--genre" && args[i + 1]) {
      genre = args[++i];
    } else if (a === "--concurrency" && args[i + 1]) {
      concurrency = Number(args[++i]);
    } else if (a === "--models" && args[i + 1]) {
      models = args[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (a === "--out" && args[i + 1]) {
      outMd = args[++i];
    } else if (a === "--json" && args[i + 1]) {
      outJson = args[++i];
    } else if (a === "--offline") {
      // Deterministic, network-free mode: the local style-rule engine stands in
      // for the AI stage. Results are labelled SIMULATED and are NOT comparable
      // to full-pipeline (proxy + LanguageTool) numbers.
      offline = true;
    } else if (a === "--no-lt") {
      // Live AI proxy + local style rules, no LanguageTool. Used when the shared
      // LT instance is unavailable; clearly labelled in the report.
      noLt = true;
    }
  }
  return { limit, concurrency, models, outMd, outJson, genre, offline, noLt };
}

/**
 * Deterministic stand-in for the AI analyzer used only in --offline mode.
 * It never calls the network and does not read expectedFixes (no answer key):
 * it is exactly the local, deterministic style-rule engine. This lets the
 * offline run measure local rule/merge coverage honestly when the proxy or
 * LanguageTool is unavailable.
 */
function offlineSuggestions(item: EvalItem): Suggestion[] {
  return runStyleRules({ text: item.text, goals: item.goals, dictionary: [] });
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

function findSpan(text: string, target: string): { start: number; end: number } {
  const start = text.indexOf(target);
  if (start === -1) {
    throw new Error(`Eval dataset target not found in text: "${target}" in "${text}"`);
  }
  return { start, end: start + target.length };
}

/**
 * Every occurrence of a target. A phrase like "literally" or "really great"
 * often appears twice in a tweet; flagging any occurrence should count as
 * finding the issue. The old harness only checked the first, mis-scoring valid
 * fixes as a miss plus a false positive.
 */
function findAllSpans(text: string, target: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = [];
  let from = 0;
  for (;;) {
    const start = text.indexOf(target, from);
    if (start === -1) break;
    spans.push({ start, end: start + target.length });
    from = start + Math.max(1, target.length);
  }
  if (spans.length === 0) {
    throw new Error(`Eval dataset target not found in text: "${target}" in "${text}"`);
  }
  return spans;
}

function spansOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function scoreItem(
  item: EvalItem,
  model: string,
  suggestions: Suggestion[],
  latencyMs: number,
  error?: string,
): ItemScore {
  let invalidOffsets = 0;
  for (const s of suggestions) {
    if (item.text.slice(s.start, s.end) !== s.original) {
      invalidOffsets++;
    }
  }

  const expectedSpans = item.expectedFixes.map((ef) => ({
    ...ef,
    spans: findAllSpans(item.text, ef.target),
  }));

  const matchedExpected = new Set<number>();
  const matchedSuggestions = new Set<number>();

  for (let ei = 0; ei < expectedSpans.length; ei++) {
    const exp = expectedSpans[ei];
    for (let si = 0; si < suggestions.length; si++) {
      const sug = suggestions[si];
      if (exp.spans.some((sp) => spansOverlap(sp.start, sp.end, sug.start, sug.end))) {
        matchedExpected.add(ei);
        matchedSuggestions.add(si);
      }
    }
  }

  const tp = matchedExpected.size;
  const fn = expectedSpans.length - tp;
  const fp = suggestions.length - matchedSuggestions.size;

  const missedTargets = expectedSpans
    .filter((_, idx) => !matchedExpected.has(idx))
    .map((e) => ({ target: e.target, category: e.category }));

  const extraOriginals = suggestions
    .filter((_, idx) => !matchedSuggestions.has(idx))
    .map((s) => s.original);

  return {
    id: item.id,
    genre: item.genre,
    model,
    latencyMs,
    tp,
    fp,
    fn,
    invalidOffsets,
    returnedCount: suggestions.length,
    missedTargets,
    extraOriginals,
    error,
  };
}

function summarizeModel(
  model: string,
  items: EvalItem[],
  scores: ItemScore[],
): ModelSummary {
  const itemMap = new Map(items.map((i) => [i.id, i]));
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let invalidOffsets = 0;
  let returnedCount = 0;
  let errors = 0;
  let cleanTotal = 0;
  let cleanPassed = 0;

  const catTotals: Record<Category, { matched: number; total: number }> = {
    correctness: { matched: 0, total: 0 },
    clarity: { matched: 0, total: 0 },
    engagement: { matched: 0, total: 0 },
    delivery: { matched: 0, total: 0 },
  };

  for (const s of scores) {
    tp += s.tp;
    fp += s.fp;
    fn += s.fn;
    invalidOffsets += s.invalidOffsets;
    returnedCount += s.returnedCount;
    if (s.error) errors++;

    const item = itemMap.get(s.id)!;
    if (item.expectedFixes.length === 0) {
      cleanTotal++;
      if (s.fp === 0) cleanPassed++;
    }

    const missedSet = new Set(s.missedTargets.map((m) => m.target));
    for (const ef of item.expectedFixes) {
      if (ef.category) {
        catTotals[ef.category].total++;
        if (!missedSet.has(ef.target)) {
          catTotals[ef.category].matched++;
        }
      }
    }
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  const latencies = scores.map((s) => s.latencyMs).sort((a, b) => a - b);
  const meanMs =
    latencies.reduce((acc, v) => acc + v, 0) / Math.max(1, latencies.length);

  const genres: EvalGenre[] = ["email", "essay", "tweet", "slack", "cover_letter"];
  const byGenre = {} as ModelSummary["byGenre"];
  for (const g of genres) {
    const gs = scores.filter((s) => s.genre === g);
    const gtp = gs.reduce((a, b) => a + b.tp, 0);
    const gfp = gs.reduce((a, b) => a + b.fp, 0);
    const gfn = gs.reduce((a, b) => a + b.fn, 0);
    const gp = gtp + gfp > 0 ? gtp / (gtp + gfp) : 1;
    const gr = gtp + gfn > 0 ? gtp / (gtp + gfn) : 1;
    const gf1 = gp + gr > 0 ? (2 * gp * gr) / (gp + gr) : 0;
    const gLat = gs.map((s) => s.latencyMs).sort((a, b) => a - b);
    byGenre[g] = {
      precision: gp,
      recall: gr,
      f1: gf1,
      p50Ms: percentile(gLat, 50),
      count: gs.length,
    };
  }

  const byCategoryRecall = {} as ModelSummary["byCategoryRecall"];
  for (const c of ["correctness", "clarity", "engagement", "delivery"] as Category[]) {
    const { matched, total } = catTotals[c];
    byCategoryRecall[c] = {
      matched,
      total,
      recall: total > 0 ? matched / total : 1,
    };
  }

  const sampleMisses = scores
    .filter((s) => s.fn > 0 || s.fp > 0)
    .slice(0, 12)
    .map((s) => ({
      id: s.id,
      text: itemMap.get(s.id)!.text,
      missed: s.missedTargets.map((m) => `${m.target}${m.category ? ` (${m.category})` : ""}`),
      extra: s.extraOriginals,
    }));

  return {
    model,
    items: scores.length,
    tp,
    fp,
    fn,
    precision,
    recall,
    f1,
    offsetValidityPct:
      returnedCount > 0 ? ((returnedCount - invalidOffsets) / returnedCount) * 100 : 100,
    cleanPassRatePct: cleanTotal > 0 ? (cleanPassed / cleanTotal) * 100 : 100,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    meanMs,
    errors,
    byGenre,
    byCategoryRecall,
    sampleMisses,
  };
}

function formatPct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function renderMarkdownReport(summaries: ModelSummary[], datasetSize: number, offline = false, noLt = false): string {
  const lines: string[] = [];
  lines.push("# Quill Engine Evaluation Results");
  lines.push("");
  if (noLt) {
    lines.push("> **PARTIAL PIPELINE — live AI proxy + local style rules, NO LanguageTool.**");
    lines.push("> The shared LanguageTool instance was unavailable. Numbers are real AI");
    lines.push("> measurements but omit LanguageTool's grammar/spelling layer, so absolute");
    lines.push("> values are not comparable to the full-pipeline report in EVALS.md.");
    lines.push("");
  }
  if (offline) {
    lines.push("> **SIMULATED / OFFLINE RESULTS — NOT comparable to full-pipeline numbers.**");
    lines.push("> No proxy or LanguageTool was used. The deterministic local style-rule engine");
    lines.push("> stood in for the AI analyzer, so these numbers measure local rule/merge");
    lines.push("> coverage only. Model columns are labels, not distinct models.");
    lines.push("");
  }
  lines.push(`- **Dataset**: ${datasetSize} real-style texts across 5 genres (emails, essays, tweets, Slack messages, cover letters), including clean negative controls.`);
  lines.push(offline
    ? "- **Pipeline**: OFFLINE — local style rules only (no LanguageTool, no AI proxy). SIMULATED."
    : noLt
      ? "- **Pipeline**: partial — local style rules + AI analyzer (no LanguageTool)."
      : "- **Pipeline**: LanguageTool 6.6 (`picky` mode) + AI analyzer (`analyzeWithAI`) + `mergeAndRankSuggestions`.");
  lines.push(`- **Date**: ${new Date().toISOString()}`);
  lines.push("");
  lines.push("## Overall Model Comparison");
  lines.push("");
  lines.push(
    "| Model | Precision | Recall | F1 | Clean Pass | Offset Valid | p50 Latency | p95 Latency | Mean Latency | Errors |",
  );
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const s of summaries) {
    lines.push(
      `| \`${s.model}\` | ${formatPct(s.precision)} | ${formatPct(s.recall)} | ${formatPct(s.f1)} | ${s.cleanPassRatePct.toFixed(1)}% | ${s.offsetValidityPct.toFixed(1)}% | ${s.p50Ms.toFixed(0)} ms | ${s.p95Ms.toFixed(0)} ms | ${s.meanMs.toFixed(0)} ms | ${s.errors} |`,
    );
  }

  lines.push("");
  lines.push("## Recall by Category");
  lines.push("");
  lines.push("| Model | Correctness | Clarity | Engagement | Delivery |");
  lines.push("|---|---:|---:|---:|---:|");
  for (const s of summaries) {
    const c = s.byCategoryRecall;
    lines.push(
      `| \`${s.model}\` | ${formatPct(c.correctness.recall)} (${c.correctness.matched}/${c.correctness.total}) | ${formatPct(c.clarity.recall)} (${c.clarity.matched}/${c.clarity.total}) | ${formatPct(c.engagement.recall)} (${c.engagement.matched}/${c.engagement.total}) | ${formatPct(c.delivery.recall)} (${c.delivery.matched}/${c.delivery.total}) |`,
    );
  }

  lines.push("");
  lines.push("## Breakdown by Genre");
  lines.push("");
  for (const s of summaries) {
    lines.push(`### \`${s.model}\``);
    lines.push("");
    lines.push("| Genre | Count | Precision | Recall | F1 | p50 Latency |");
    lines.push("|---|---:|---:|---:|---:|---:|");
    for (const [genre, g] of Object.entries(s.byGenre)) {
      lines.push(
        `| ${genre} | ${g.count} | ${formatPct(g.precision)} | ${formatPct(g.recall)} | ${formatPct(g.f1)} | ${g.p50Ms.toFixed(0)} ms |`,
      );
    }
    lines.push("");
  }

  lines.push("## Where the Fast Path (`claude-haiku-5-5`) Is Weak (Honest Assessment)");
  lines.push("");
  const fast = summaries.find((s) => s.model === "claude-haiku-5-5") ?? summaries[0];
  if (fast) {
    lines.push(
      `1. **False Positives / Over-flagging on Clean Prose**: On clean negative-control texts, \`${fast.model}\` passed ${fast.cleanPassRatePct.toFixed(1)}% without extra flags (overall precision ${formatPct(fast.precision)}, FP=${fast.fp}). Fast models occasionally offer optional stylistic tweaks on already solid sentences.`,
    );
    lines.push(
      `2. **Category-Specific Gaps**: Recall by category on \`${fast.model}\` was Correctness ${formatPct(fast.byCategoryRecall.correctness.recall)}, Clarity ${formatPct(fast.byCategoryRecall.clarity.recall)}, Engagement ${formatPct(fast.byCategoryRecall.engagement.recall)}, Delivery ${formatPct(fast.byCategoryRecall.delivery.recall)}.`,
    );
    lines.push(
      `3. **Latency vs Quality Tradeoff**: Median latency was ${fast.p50Ms.toFixed(0)} ms (p95 ${fast.p95Ms.toFixed(0)} ms), well inside the 4 s \`/check\` budget, whereas larger/thinking models trade higher latency for deeper semantic judgement.`,
    );
    if (fast.sampleMisses.length > 0) {
      lines.push("");
      lines.push("### Sample Fast-Path Misses / Extra Flags");
      lines.push("");
      for (const m of fast.sampleMisses.slice(0, 8)) {
        lines.push(
          `- **${m.id}**: missed=[${m.missed.join(", ")}] extra=[${m.extra.join(", ")}]`,
        );
      }
    }
  }

  return lines.join("\n") + "\n";
}

async function main() {
  const { limit, concurrency, models, outMd, outJson, genre, offline, noLt } = parseArgs();
  const filtered = genre
    ? EVAL_DATASET.filter((i) => i.genre === genre)
    : EVAL_DATASET;
  const items = filtered.slice(0, limit);

  // Validate dataset spans before calling any models
  for (const item of items) {
    for (const ef of item.expectedFixes) {
      findSpan(item.text, ef.target);
    }
  }
  console.log(`Validated ${items.length} eval items (${offline ? "OFFLINE/SIMULATED" : noLt ? "partial: live AI proxy + local rules (NO LanguageTool)" : "full pipeline: proxy + LanguageTool"}).`);

  let rules: RulesChecker | null = null;
  if (!offline && !noLt) {
    // Reuse a shared LanguageTool when present (set QUILL_EVAL_LT_PORT), else
    // fall back to the default private port. Never hard-code a single port.
    const ltPort = Number(process.env.QUILL_EVAL_LT_PORT ?? 8731);
    rules = new RulesChecker({ ltPort });
    await rules.start();
    console.log(`LanguageTool ready for evals on port ${ltPort}.`);
  }

  const summaries: ModelSummary[] = [];

  try {
    for (const model of models) {
      console.log(`\nEvaluating ${model} across ${items.length} items (concurrency=${concurrency})...`);
      const scores: ItemScore[] = new Array(items.length);
      let cursor = 0;

      await Promise.all(
        Array.from({ length: Math.min(concurrency, items.length) }, async () => {
          while (cursor < items.length) {
            const idx = cursor++;
            const item = items[idx];
            const t0 = performance.now();
            try {
              let merged: Suggestion[];
              if (offline) {
                merged = offlineSuggestions(item);
              } else {
                const [ruleSugs, aiRes] = await Promise.all([
                  noLt
                    ? Promise.resolve(runStyleRules({
                        text: item.text,
                        goals: item.goals,
                        dictionary: [],
                      }))
                    : rules!.check({
                        text: item.text,
                        language: item.language,
                        goals: item.goals,
                      }),
                  analyzeWithAI({
                    text: item.text,
                    language: item.language,
                    goals: item.goals,
                    modelOverride: model,
                    skipCache: true,
                  }),
                ]);
                merged = mergeAndRankSuggestions(ruleSugs, aiRes.suggestions);
              }
              const elapsed = performance.now() - t0;
              scores[idx] = scoreItem(item, model, merged, elapsed);
            } catch (err) {
              const elapsed = performance.now() - t0;
              scores[idx] = scoreItem(
                item,
                model,
                [],
                elapsed,
                err instanceof Error ? err.message : String(err),
              );
            }
          }
        }),
      );

      const summary = summarizeModel(model, items, scores);
      summaries.push(summary);
      console.log(
        `[${offline ? "SIMULATED " : ""}${model}] P=${formatPct(summary.precision)} R=${formatPct(summary.recall)} F1=${formatPct(summary.f1)} clean=${summary.cleanPassRatePct.toFixed(1)}% p50=${summary.p50Ms.toFixed(0)}ms p95=${summary.p95Ms.toFixed(0)}ms errors=${summary.errors}`,
      );
    }
  } finally {
    if (rules) await rules.stop();
  }

  if (outJson) {
    fs.mkdirSync(path.dirname(outJson), { recursive: true });
    fs.writeFileSync(outJson, JSON.stringify(summaries, null, 2), "utf8");
  }
  if (outMd) {
    fs.mkdirSync(path.dirname(outMd), { recursive: true });
    fs.writeFileSync(outMd, renderMarkdownReport(summaries, items.length, offline, noLt), "utf8");
    console.log(`Wrote report to ${outMd}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
