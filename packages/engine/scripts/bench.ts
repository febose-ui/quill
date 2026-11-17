/**
 * Speed benchmark harness for the Quill engine rules path (/check/fast).
 *
 * Run with:
 *   cd packages/engine && npx tsx scripts/bench.ts [--iters 5] [--out /tmp/bench.json]
 *
 * The harness measures, against a real local LanguageTool (default
 * 127.0.0.1:8731) or a deterministic in-process fake when LT is unavailable:
 *   - cold / check/fast for short (≈30), 2,000 and 10,000 word documents
 *   - warm unchanged (cache hit)
 *   - single-paragraph edit (incremental)
 *   - time-to-first-underline via the additive visibleRange hint
 *   - end-to-end HTTP latency for the first visible underline
 *   - heap / RSS memory used by a 10,000 word check
 *
 * Output is a Markdown table on stdout; --out additionally writes raw JSON.
 * The `mode` field in the JSON is "live" (real LT) or "simulated" (fake).
 */
import fs from "node:fs";
import path from "node:path";
import { RulesChecker } from "../src/rules/languagetool.js";
import { QuillEngineServer } from "../src/server.js";
import { StatsStore } from "../src/stats/db.js";
import type { Suggestion, VisibleRange } from "../src/types.js";
import { splitParagraphs } from "../src/utils/text.js";

type Mode = "live" | "simulated";

type ScenarioResult = {
  name: string;
  medianMs: number;
  p90Ms: number;
  minMs: number;
  suggestions: number;
};

type BenchReport = {
  mode: Mode;
  ltUrl: string;
  iters: number;
  date: string;
  scenarios: ScenarioResult[];
  memory: {
    heapUsedDeltaMb: number;
    rssDeltaMb: number;
    heapUsedAfterMb: number;
  };
  http: {
    visibleRangeMs: number;
    fullMs: number;
    firstUnderlineMs: number;
    firstUnderlineSuggestions: number;
  };
};

function parseArgs() {
  const args = process.argv.slice(2);
  let iters = 5;
  let out = "";
  let ltUrl = process.env.QUILL_LT_URL ?? "http://127.0.0.1:8731";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--iters" && args[i + 1]) iters = Number(args[++i]);
    else if (args[i] === "--out" && args[i + 1]) out = args[++i];
    else if (args[i] === "--lt-url" && args[i + 1]) ltUrl = args[++i];
  }
  return { iters: Math.max(1, iters), out, ltUrl };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

// A fixed vocabulary keeps generated docs deterministic across runs.
const WORDS = [
  "the", "quick", "brown", "fox", "jumps", "over", "lazy", "dog", "team",
  "ship", "release", "notes", "clear", "concise", "useful", "metric", "plan",
  "review", "draft", "launch", "customer", "feedback", "design", "quality",
  "meeting", "agenda", "follow", "up", "status", "update", "roadmap", "risk",
  "mitigation", "owner", "timeline", "milestone", "budget", "growth", "revenue",
  "retention", "onboarding", "channel", "experiment", "result", "learning",
  "decision", "tradeoff", "impact", "priority", "scope", "delivery", "handoff",
];

/** Deterministic document of roughly `words` words, with a few known typos. */
function makeDoc(words: number, salt = 0): string {
  const paras: string[] = [];
  let w = 0;
  let saltOffset = salt;
  while (w < words) {
    const len = Math.min(28, words - w);
    const parts: string[] = [];
    for (let i = 0; i < len; i++) {
      let word = WORDS[(w + i + saltOffset) % WORDS.length];
      // Inject a handful of spelling errors so LT has work to do.
      if ((w + i) % 97 === 13) word = "teh";
      else if ((w + i) % 89 === 29) word = "recieve";
      parts.push(word);
    }
    const line = parts.join(" ");
    paras.push(line.charAt(0).toUpperCase() + line.slice(1) + ".");
    w += len;
    saltOffset += 1;
  }
  return paras.join("\n\n");
}

/** A deterministic fake used only when LanguageTool is unreachable. */
function makeFakeChecker(): RulesChecker {
  return {
    isHealthy: async () => true,
    start: async () => {},
    stop: async () => {},
    clearCaches: () => {},
    check: async (params: { text: string; visibleRange?: VisibleRange }): Promise<Suggestion[]> => {
      const out: Suggestion[] = [];
      const paras = splitParagraphs(params.text);
      // Simulate per-paragraph work so the cost model resembles LT.
      for (const p of paras) {
        for (const typo of ["teh", "recieve"]) {
          let from = 0;
          for (;;) {
            const rel = p.text.indexOf(typo, from);
            if (rel === -1) break;
            const start = p.start + rel;
            out.push({
              id: `fake-${start}`,
              start,
              end: start + typo.length,
              original: typo,
              replacements: [typo === "teh" ? "the" : "receive"],
              category: "correctness",
              title: "Spelling",
              message: "Simulated spelling check.",
              source: "rules",
            });
            from = rel + typo.length;
          }
        }
      }
      const range = params.visibleRange;
      if (range) {
        return out.filter((s) => s.end >= range.start && s.start <= range.end);
      }
      return out;
    },
  } as unknown as RulesChecker;
}

async function ltReachable(ltUrl: string): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${ltUrl}/v2/languages`, { signal: controller.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

async function timeCheck(
  checker: RulesChecker,
  text: string,
  visibleRange?: VisibleRange,
): Promise<{ ms: number; suggestions: number }> {
  const t0 = performance.now();
  const suggestions = await checker.check(
    visibleRange
      ? { text, visibleRange, language: "en-US" }
      : { text, language: "en-US" },
  );
  return { ms: performance.now() - t0, suggestions: suggestions.length };
}

function summarize(name: string, samples: { ms: number; suggestions: number }[]): ScenarioResult {
  const times = samples.map((s) => s.ms).sort((a, b) => a - b);
  return {
    name,
    medianMs: Math.round(percentile(times, 50) * 10) / 10,
    p90Ms: Math.round(percentile(times, 90) * 10) / 10,
    minMs: Math.round(times[0] * 10) / 10,
    suggestions: samples[0]?.suggestions ?? 0,
  };
}

function makeChecker(mode: Mode, ltUrl: string): RulesChecker {
  if (mode === "simulated") return makeFakeChecker();
  const url = new URL(ltUrl);
  return new RulesChecker({ ltHost: url.hostname, ltPort: Number(url.port) || 80 });
}

async function measureHttp(
  checker: RulesChecker,
  text: string,
  visibleRange: VisibleRange,
): Promise<{ visibleRangeMs: number; fullMs: number }> {
  const stats = new StatsStore(":memory:");
  const server = new QuillEngineServer({ rules: checker, stats });
  const addr = await server.listen(0, "127.0.0.1");
  const url = `http://${addr.host}:${addr.port}/check/fast`;
  try {
    async function post(body: unknown): Promise<number> {
      const t0 = performance.now();
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      await res.text();
      return performance.now() - t0;
    }
    const visibleRangeMs = await post({ text, visibleRange, language: "en-US" });
    const fullMs = await post({ text, language: "en-US" });
    return { visibleRangeMs, fullMs };
  } finally {
    await server.close();
    stats.close();
  }
}

async function main() {
  const { iters, out, ltUrl } = parseArgs();
  const live = await ltReachable(ltUrl);
  const mode: Mode = live ? "live" : "simulated";
  const checker = makeChecker(mode, ltUrl);
  const scenarios: ScenarioResult[] = [];

  const warmup = makeDoc(200);
  await checker.check({ text: warmup, language: "en-US" }).catch(() => {});

  const sizes = [
    { label: "short (~30 words)", words: 30 },
    { label: "2,000 words", words: 2000 },
    { label: "10,000 words", words: 10000 },
  ];

  let heapBefore = 0;
  let rssBefore = 0;
  let heapAfter = 0;
  let rssAfter = 0;

  for (const size of sizes) {
    const text = makeDoc(size.words, size.words);

    // Cold: empty caches before each sample.
    const cold: { ms: number; suggestions: number }[] = [];
    for (let i = 0; i < iters; i++) {
      checker.clearCaches();
      cold.push(await timeCheck(checker, text));
    }
    scenarios.push(summarize(`cold ${size.label}`, cold));

    // Warm unchanged: docCache/style-cache hit.
    const warm: { ms: number; suggestions: number }[] = [];
    for (let i = 0; i < iters; i++) warm.push(await timeCheck(checker, text));
    scenarios.push(summarize(`warm unchanged ${size.label}`, warm));

    // Incremental: change one different paragraph on every sample.
    const paras = splitParagraphs(text);
    const editSamples: { ms: number; suggestions: number }[] = [];
    await checker.check({ text, language: "en-US" });
    for (let i = 0; i < iters; i++) {
      const target = paras[i % paras.length];
      const extra = ` extra${i}`;
      const edited =
        text.slice(0, target.end - 1) +
        " notably" +
        extra +
        text.slice(target.end - 1);
      editSamples.push(await timeCheck(checker, edited));
    }
    scenarios.push(summarize(`one-paragraph edit ${size.label}`, editSamples));

    if (size.words === 10000) {
      global.gc?.();
      const before = process.memoryUsage();
      heapBefore = before.heapUsed;
      rssBefore = before.rss;
      const memText = makeDoc(10000, 99999);
      checker.clearCaches();
      await checker.check({ text: memText, language: "en-US" });
      const after = process.memoryUsage();
      heapAfter = after.heapUsed;
      rssAfter = after.rss;
    }
  }

  // Time-to-first-underline: visibleRange on a cold 10k-word document.
  const longText = makeDoc(10000, 424242);
  const firstParas = splitParagraphs(longText);
  const visibleRange: VisibleRange = {
    start: firstParas[0].start,
    end: firstParas[2].end,
  };

  checker.clearCaches();
  const fu = await timeCheck(checker, longText, visibleRange);
  checker.clearCaches();
  const fullCheck = await timeCheck(checker, longText);

  const httpTimes = await measureHttp(checker, longText, visibleRange);

  const report: BenchReport = {
    mode,
    ltUrl,
    iters,
    date: new Date().toISOString(),
    scenarios,
    memory: {
      heapUsedDeltaMb: Math.round(((heapAfter - heapBefore) / 1048576) * 100) / 100,
      rssDeltaMb: Math.round(((rssAfter - rssBefore) / 1048576) * 100) / 100,
      heapUsedAfterMb: Math.round((heapAfter / 1048576) * 100) / 100,
    },
    http: {
      visibleRangeMs: Math.round(httpTimes.visibleRangeMs * 10) / 10,
      fullMs: Math.round(httpTimes.fullMs * 10) / 10,
      firstUnderlineMs: Math.round(fu.ms * 10) / 10,
      firstUnderlineSuggestions: fu.suggestions,
    },
  };

  console.log(formatReport(report));
  if (out) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(report, null, 2), "utf8");
  }
}

function formatReport(r: BenchReport): string {
  const lines: string[] = [];
  lines.push(`# Engine speed benchmark (${r.mode === "live" ? "LIVE LanguageTool" : "SIMULATED fake"})`);
  lines.push(`LT: ${r.ltUrl}  |  iters: ${r.iters}  |  ${r.date}`);
  lines.push("");
  lines.push("| Scenario | min (ms) | median (ms) | p90 (ms) | suggestions |");
  lines.push("|---|---:|---:|---:|---:|");
  for (const s of r.scenarios) {
    lines.push(
      `| ${s.name} | ${s.minMs} | ${s.medianMs} | ${s.p90Ms} | ${s.suggestions} |`,
    );
  }
  lines.push("");
  lines.push("| Time-to-first-underline | ms |");
  lines.push("|---|---:|");
  lines.push(`| visibleRange check (core) | ${r.http.firstUnderlineMs} |`);
  lines.push(`| visibleRange check (HTTP /check/fast) | ${r.http.visibleRangeMs} |`);
  lines.push(`| full long-doc check (HTTP /check/fast) | ${r.http.fullMs} |`);
  lines.push("");
  lines.push("| Memory (10k-word check) | MB |");
  lines.push("|---|---:|");
  lines.push(`| heapUsed delta | ${r.memory.heapUsedDeltaMb} |`);
  lines.push(`| RSS delta | ${r.memory.rssDeltaMb} |`);
  lines.push(`| heapUsed after | ${r.memory.heapUsedAfterMb} |`);
  return lines.join("\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
