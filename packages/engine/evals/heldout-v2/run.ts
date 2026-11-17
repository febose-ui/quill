/**
 * CLI entry point for the held-out v2 accuracy harness.
 *
 * Usage (from the engine package):
 *   pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=rules
 *   pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=rules-lt
 *   pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=full
 *   pnpm --filter engine exec tsx evals/heldout-v2/run.ts --config=all \
 *     --out-md=docs/engine/EVALS.md --out-json=docs/engine/evals-history
 *
 * The three configs are:
 *  - rules    : runStyleRules only (fully local, deterministic).
 *  - rules-lt : local rules + local LanguageTool, merged.
 *  - full     : local rules + local LanguageTool + local AI seam pinned to
 *               claude-haiku-5-5, merged via mergeAndRankSuggestions. No Opus
 *               or Grok. AI and LT are reached only through the documented
 *               local model seam (./ai.ts, ./lt.ts); no other network calls.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Goals } from "../../src/types.js";
import { mergeAndRankSuggestions } from "../../src/engine/merge.js";
import { runStyleRules } from "../../src/rules/style-rules.js";
import { HELDOUT_V2 } from "./index.js";
import { DATASET_VERSION } from "./meta.js";
import type { V2Item, V2Register } from "./types.js";
import { scoreItems, type ConfigScore, type SuggestFn } from "./harness.js";
import {
  HELDOUT_V2_HEADING,
  renderHeldoutV2Markdown,
  upsertMarkdownSection,
  writeJsonHistory,
  type ReportMeta,
} from "./report.js";
// Local seams owned by another agent. Signatures (see final report):
//   withLocalLanguageTool<T>(fn: (check: (text: string, language: string)
//     => Promise<Suggestion[]>) => Promise<T>): Promise<T>
//   runFastAI(text: string, language: string): Promise<Suggestion[]>
// runFastAI is pinned internally to claude-haiku-5-5; no model argument needed.
import { withLocalLanguageTool } from "./lt.js";
import { runFastAI, upstreamStats } from "./ai.js";

const FULL_MODEL = "claude-haiku-5-5";
const CONFIGS = ["rules", "rules-lt", "full", "all"] as const;
type Config = (typeof CONFIGS)[number];

const GOALS_BY_REGISTER: Record<V2Register, Goals> = {
  essay: {
    audience: "knowledgeable",
    formality: "formal",
    domain: "academic",
    intent: "inform",
  },
  email: {
    audience: "general",
    formality: "neutral",
    domain: "email",
    intent: "inform",
  },
  chat: {
    audience: "general",
    formality: "informal",
    domain: "casual",
    intent: "inform",
  },
  technical: {
    audience: "expert",
    formality: "neutral",
    domain: "general",
    intent: "inform",
  },
};

/** repo root: heldout-v2 -> evals -> engine -> packages -> quill-engine */
const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const DEFAULT_MD = path.join(REPO_ROOT, "docs", "engine", "EVALS.md");
const DEFAULT_JSON_DIR = path.join(
  REPO_ROOT,
  "docs",
  "engine",
  "evals-history",
);

function goalsFor(item: V2Item): Goals {
  return GOALS_BY_REGISTER[item.register];
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function printUsage(): void {
  console.log(
    [
      "Held-out v2 evaluation harness",
      "",
      "Usage:",
      "  run.ts --config=rules|rules-lt|full|all [--out-md=<file>] [--out-json=<file|dir>]",
      "",
      "Options:",
      "  --config   Pipeline to run (default: all).",
      "  --out-md   Markdown file to upsert (default: docs/engine/EVALS.md).",
      "  --out-json JSON file, or directory for a timestamped file",
      "             (default: docs/engine/evals-history/).",
      "  -h, --help Show this help.",
    ].join("\n"),
  );
}

interface CliArgs {
  config: Config;
  outMd: string;
  outJson: string | undefined;
}

function parseArgs(argv: string[]): CliArgs {
  let config: Config = "all";
  let outMd = DEFAULT_MD;
  let outJson: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      printUsage();
      process.exit(0);
    } else if (a.startsWith("--config=")) {
      config = a.slice("--config=".length) as Config;
    } else if (a === "--config") {
      config = argv[++i] as Config;
    } else if (a.startsWith("--out-md=")) {
      outMd = a.slice("--out-md=".length);
    } else if (a === "--out-md") {
      outMd = argv[++i];
    } else if (a.startsWith("--out-json=")) {
      outJson = a.slice("--out-json=".length);
    } else if (a === "--out-json") {
      outJson = argv[++i];
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }

  if (!CONFIGS.includes(config)) {
    throw new Error(`Invalid --config "${config}". Expected: ${CONFIGS.join("|")}`);
  }
  if (!outMd) throw new Error("--out-md requires a file path");

  return { config, outMd: path.resolve(outMd), outJson };
}

async function runRules(items: readonly V2Item[]): Promise<ConfigScore> {
  const suggestFn: SuggestFn = (item) =>
    runStyleRules({ text: item.text, goals: goalsFor(item), dictionary: [] });
  return scoreItems(items, suggestFn, "rules");
}

async function runRulesLt(items: readonly V2Item[]): Promise<ConfigScore> {
  return withLocalLanguageTool(async (check) => {
    const suggestFn: SuggestFn = async (item) => {
      const goals = goalsFor(item);
      const [ltSuggestions, ruleSuggestions] = await Promise.all([
        check(item.text, item.language),
        Promise.resolve(
          runStyleRules({ text: item.text, goals, dictionary: [] }),
        ),
      ]);
      return mergeAndRankSuggestions(ruleSuggestions, ltSuggestions);
    };
    return scoreItems(items, suggestFn, "rules-lt");
  });
}

async function runFull(items: readonly V2Item[]): Promise<ConfigScore> {
  return withLocalLanguageTool(async (check) => {
    const suggestFn: SuggestFn = async (item) => {
      const goals = goalsFor(item);
      const ruleSuggestions = runStyleRules({
        text: item.text,
        goals,
        dictionary: [],
      });
      const [ltSuggestions, aiSuggestions] = await Promise.all([
        check(item.text, item.language),
        runFastAI(item.text, item.language),
      ]);
      return mergeAndRankSuggestions(
        [...ruleSuggestions, ...ltSuggestions],
        aiSuggestions,
      );
    };
    const score = await scoreItems(items, suggestFn, "full", FULL_MODEL);
    return Object.assign(score, { upstreamFailures: upstreamStats.failures, upstreamRetries: upstreamStats.retries });
  });
}

async function main(): Promise<void> {
  const { config, outMd, outJson } = parseArgs(process.argv.slice(2));
  const items = HELDOUT_V2;
  const date = new Date();
  const results: ConfigScore[] = [];

  if (config === "rules" || config === "all") {
    results.push(await runRules(items));
  }
  if (config === "rules-lt" || config === "all") {
    results.push(await runRulesLt(items));
  }
  if (config === "full" || config === "all") {
    results.push(await runFull(items));
  }

  const meta: ReportMeta = {
    date: date.toISOString(),
    datasetVersion: DATASET_VERSION,
    itemCount: items.length,
    ...(config === "full" || config === "all" ? { fullModel: FULL_MODEL } : {}),
  };

  console.log(`Upstream failed attempts=${upstreamStats.failures}; retries=${upstreamStats.retries}`);
  const section = renderHeldoutV2Markdown(results, meta);
  upsertMarkdownSection(outMd, section, HELDOUT_V2_HEADING);

  const jsonPath = writeJsonHistory(
    outJson,
    DEFAULT_JSON_DIR,
    {
      kind: "heldout-v2",
      date: meta.date,
      datasetVersion: DATASET_VERSION,
      configs: results.map((r) => r.config),
      results,
    },
    date,
  );

  for (const r of results) {
    console.log(
      `[${r.config}] P=${pct(r.overall.precision)} R=${pct(r.overall.recall)} ` +
        `F1=${pct(r.overall.f1)} offset=${r.offsetValidityPct.toFixed(1)}% ` +
        `falseFlag=${r.falseFlagRatePct.toFixed(1)}% ` +
        `p50=${r.p50Ms.toFixed(0)}ms p95=${r.p95Ms.toFixed(0)}ms errors=${r.errors}`,
    );
  }
  console.log(`Wrote markdown section to ${outMd}`);
  console.log(`Wrote JSON history to ${jsonPath}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? (err.stack ?? err.message) : String(err));
  process.exit(1);
});
