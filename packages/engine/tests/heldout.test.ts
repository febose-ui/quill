import { describe, expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.ts";
import type { Suggestion } from "../src/types.ts";
import { HELDOUT_CLEAN, HELDOUT_DATASET, HELDOUT_MISTAKES } from "../evals/heldout.ts";

type Score = {
  id: string;
  text: string;
  expected: string[];
  flags: string[];
  missed: string[];
  invalidOffsets: number;
};

function score(item: (typeof HELDOUT_DATASET)[number]): Score {
  const suggestions: Suggestion[] = runStyleRules({
    text: item.text,
    goals: item.goals,
    dictionary: [],
  });
  const invalidOffsets = suggestions.filter(
    (s) => item.text.slice(s.start, s.end) !== s.original,
  ).length;

  const matched = new Set<number>();
  const missed: string[] = [];
  for (const expected of item.expectedFixes) {
    const start = item.text.toLowerCase().indexOf(expected.target.toLowerCase());
    const hit =
      start >= 0 &&
      suggestions.some(
        (s) => s.start < start + expected.target.length && s.end > start,
      );
    if (hit) matched.add(start);
    else missed.push(expected.target);
  }
  return {
    id: item.id,
    text: item.text,
    expected: item.expectedFixes.map((fix) => fix.target),
    flags: suggestions.map((s) => s.original),
    missed,
    invalidOffsets,
  };
}

const results = HELDOUT_DATASET.map(score);
const mistakes = results.filter((r) => r.id.startsWith("ho-"));
const clean = results.filter((r) => r.id.startsWith("hc-"));

const tp = mistakes.reduce((sum, r) => sum + r.expected.length - r.missed.length, 0);
const fn = mistakes.reduce((sum, r) => sum + r.missed.length, 0);
const fp = mistakes.reduce(
  (sum, r) => sum + r.flags.filter((flag) => !r.expected.some((e) => flag.includes(e) || e.includes(flag))).length,
  0,
);
const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
const cleanPasses = clean.filter((r) => r.flags.length === 0).length;

describe("held-out generalisation (never used to write the rules)", () => {
  it("keeps every suggestion offset valid", () => {
    expect(results.reduce((sum, r) => sum + r.invalidOffsets, 0)).toBe(0);
  });

  it("does not over-flag clean near-miss prose", () => {
    expect(clean).toHaveLength(HELDOUT_CLEAN.length);
    expect(cleanPasses / clean.length).toBeGreaterThanOrEqual(0.9);
  });

  it("catches most new-context mistakes without false alarms", () => {
    expect(mistakes).toHaveLength(HELDOUT_MISTAKES.length);
    expect(recall).toBeGreaterThanOrEqual(0.85);
    expect(precision).toBeGreaterThanOrEqual(0.95);
  });

  it("documents the current misses as an honest baseline", () => {
    const missed = mistakes.flatMap((r) => r.missed.map((target) => `${r.id}:${target}`));
    // These are real gaps, not expected behaviour. If a future rule closes one,
    // remove it from this list; if a new miss appears, add it deliberately.
    expect(missed.sort()).toEqual(
      ["ho-19:Your using"].sort(),
    );
  });
});
