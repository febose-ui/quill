/**
 * Reporting for the held-out v2 harness.
 *
 * - Renders a single, self-contained markdown section from ConfigScore[].
 * - Upserts that section into docs/engine/EVALS.md by heading (idempotent: a
 *   re-run replaces the previous block instead of appending a duplicate).
 * - Writes a timestamped JSON history record under docs/engine/evals-history/.
 */
import fs from "node:fs";
import path from "node:path";
import { V2_CATEGORIES, type ConfigScore } from "./harness.js";

/** Stable heading used both for rendering and for idempotent section replacement. */
export const HELDOUT_V2_HEADING = "## Held-out v2 accuracy (frozen set)";

export interface ReportMeta {
  /** ISO date string of the run. */
  date: string;
  /** Frozen dataset version from meta.ts. */
  datasetVersion: number;
  /** Total items scored. */
  itemCount: number;
  /** False positives from the rules stage (for the "full" config). */
  fullModel?: string;
}

export interface HistoryRecord {
  kind: "heldout-v2";
  date: string;
  datasetVersion: number;
  configs: string[];
  results: ConfigScore[];
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function ms(n: number): string {
  return n.toFixed(1);
}

function count(value: number): string {
  return String(value);
}

function categoryLabel(category: string): string {
  return category.replace(/_/g, " ");
}

/** Render the full markdown section, including its heading line. */
export function renderHeldoutV2Markdown(
  results: readonly ConfigScore[],
  meta: ReportMeta,
): string {
  const lines: string[] = [];
  lines.push(HELDOUT_V2_HEADING);
  lines.push("");
  lines.push(
    `_Generated ${meta.date} · dataset v${meta.datasetVersion} · ${meta.itemCount} items. ` +
      `Scoring: a true positive is any suggestion whose span overlaps an expected error; ` +
      `clean items have no expected errors, so every flag on them is a false positive._`,
  );
  lines.push("");

  lines.push("### Overall by config");
  lines.push("");
  lines.push("| Config | Model | Items | TP | FP | FN | Precision | Recall | F1 |");
  lines.push("|---|---|---:|---:|---:|---:|---:|---:|---:|");
  for (const r of results) {
    const o = r.overall;
    lines.push(
      `| ${r.config} | ${r.model} | ${count(o.items)} | ${count(o.tp)} | ${count(o.fp)} | ${count(o.fn)} | ${pct(o.precision)} | ${pct(o.recall)} | ${pct(o.f1)} |`,
    );
  }
  lines.push("");

  lines.push("### By V2 category (TP / FP / FN · precision · recall · F1)");
  lines.push("");
  lines.push("| Config | Category | Items | TP | FP | FN | Precision | Recall | F1 |");
  lines.push("|---|---|---:|---:|---:|---:|---:|---:|---:|");
  for (const r of results) {
    for (const c of V2_CATEGORIES) {
      const m = r.byCategory[c];
      lines.push(
        `| ${r.config} | ${categoryLabel(c)} | ${count(m.items)} | ${count(m.tp)} | ${count(m.fp)} | ${count(m.fn)} | ${pct(m.precision)} | ${pct(m.recall)} | ${pct(m.f1)} |`,
      );
    }
  }
  lines.push("");

  lines.push("### Offset validity and clean controls");
  lines.push("");
  lines.push(
    "| Config | Suggestions | Offset valid | Clean items | Clean flagged | False-flag rate | Clean FPs |",
  );
  lines.push("|---|---:|---:|---:|---:|---:|---:|");
  for (const r of results) {
    lines.push(
      `| ${r.config} | ${count(r.totalSuggestions)} | ${r.offsetValidityPct.toFixed(1)}% | ${count(r.cleanItems)} | ${count(r.cleanFlagged)} | ${r.falseFlagRatePct.toFixed(1)}% | ${count(r.cleanFalsePositives)} |`,
    );
  }
  lines.push("");

  lines.push("### Latency per item (ms, measured with performance.now())");
  lines.push("");
  lines.push("| Config | p50 | p95 | mean | Item errors |");
  lines.push("|---|---:|---:|---:|---:|");
  for (const r of results) {
    lines.push(
      `| ${r.config} | ${ms(r.p50Ms)} | ${ms(r.p95Ms)} | ${ms(r.meanMs)} | ${count(r.errors)} |`,
    );
  }
  lines.push("");

  lines.push(
    "<!-- Held-out v2 section ends. Configs: rules = runStyleRules only; " +
      "rules-lt = local rules + LocalLanguageTool; full = rules + LocalLanguageTool + " +
      "local AI seam (claude-haiku-5-5), merged with mergeAndRankSuggestions. " +
      "AI/LT are accessed through the local model seam only; no external model calls. -->",
  );

  return lines.join("\n") + "\n";
}

/**
 * Insert or replace `section` in the file identified by `filePath`, keyed by
 * `heading`. A block runs from the heading line up to (but not including) the
 * next line that starts with a level-1 or level-2 markdown heading. Existing
 * content outside the block is preserved byte-for-byte apart from the joined
 * newlines. Creates the file (and parent dirs) if it does not exist.
 */
export function upsertMarkdownSection(
  filePath: string,
  section: string,
  heading: string = HELDOUT_V2_HEADING,
): void {
  const existing = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8")
    : "";
  const lines = existing.length > 0 ? existing.split("\n") : [];

  const startIdx = lines.findIndex((line) => line.trim() === heading);
  let endIdx = lines.length;
  if (startIdx !== -1) {
    for (let i = startIdx + 1; i < lines.length; i++) {
      if (/^#{1,2}\s+/.test(lines[i])) {
        endIdx = i;
        break;
      }
    }
  }

  const block = section.replace(/\n+$/, "").split("\n");
  // Ensure exactly one blank line separates this block from what follows.
  while (block.length > 1 && block[block.length - 1] === "") block.pop();
  block.push("");

  let next: string[];
  if (startIdx === -1) {
    next = [...lines];
    while (next.length > 0 && next[next.length - 1] === "") next.pop();
    if (next.length > 0) next.push("");
    next.push(...block);
  } else {
    next = [...lines.slice(0, startIdx), ...block, ...lines.slice(endIdx)];
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, next.join("\n"), "utf8");
}

function utcTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

/**
 * Resolve the JSON output path. A path ending in `.json` is used verbatim;
 * any other value is treated as a directory and a timestamped filename is
 * appended. When omitted, `defaultDir` receives a timestamped file.
 */
export function resolveJsonPath(
  arg: string | undefined,
  defaultDir: string,
  date: Date,
): string {
  const filename = `heldout-v2-${utcTimestamp(date)}.json`;
  if (arg) {
    const resolved = path.resolve(arg);
    return resolved.toLowerCase().endsWith(".json")
      ? resolved
      : path.join(resolved, filename);
  }
  return path.join(defaultDir, filename);
}

/** Write the timestamped JSON history record and return its path. */
export function writeJsonHistory(
  outJson: string | undefined,
  defaultDir: string,
  record: HistoryRecord,
  date: Date,
): string {
  const filePath = resolveJsonPath(outJson, defaultDir, date);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(record, null, 2) + "\n", "utf8");
  return filePath;
}
