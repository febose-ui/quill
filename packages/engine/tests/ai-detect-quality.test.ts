/**
 * Frozen-split quality gate for the AI-detection detector. The split is
 * deterministic (id hash), tuning happened only on the tuning split, so these
 * thresholds gate regressions without being tunable targets themselves.
 */
import { describe, expect, it } from "vitest";
import { buildDataset, measure, splitOf } from "../evals/ai-detect/harness.js";

const dataset = buildDataset();
const frozen = dataset.filter((d) => splitOf(d.id) === "frozen");
const tuning = dataset.filter((d) => splitOf(d.id) === "tuning");

describe("AI-detection corpus and split integrity", () => {
  it("has a non-trivial, balanced-ish corpus with no split overlap", () => {
    expect(dataset.length).toBeGreaterThanOrEqual(150);
    expect(frozen.length).toBeGreaterThanOrEqual(50);
    expect(frozen.some((d) => d.ai)).toBe(true);
    expect(frozen.some((d) => !d.ai)).toBe(true);
    const frozenIds = new Set(frozen.map((d) => d.id));
    for (const t of tuning) expect(frozenIds.has(t.id)).toBe(false);
  });

  it("splits deterministically", () => {
    for (const item of dataset) {
      expect(splitOf(item.id)).toBe(splitOf(item.id));
    }
  });

  it("every item has a real id, label and non-empty text", () => {
    for (const item of dataset) {
      expect(item.id.length).toBeGreaterThan(3);
      expect(typeof item.text).toBe("string");
      expect(item.text.trim().length).toBeGreaterThan(0);
      expect(typeof item.ai).toBe("boolean");
    }
  });
});

describe("AI-detection frozen quality gate", () => {
  const m = measure(frozen);

  it("never puts human writing in the loud (high) band", () => {
    expect(m.fprHigh, JSON.stringify(m.flaggedHuman)).toBe(0);
  });

  it("keeps the hard flag rate on human writing near zero", () => {
    expect(m.fpr).toBeLessThanOrEqual(0.05);
  });

  it("catches a real share of AI writing at the soft threshold", () => {
    expect(m.recallMedium).toBeGreaterThanOrEqual(0.45);
  });

  it("ranks AI above human text with a strong AUC", () => {
    expect(m.auc).toBeGreaterThanOrEqual(0.9);
  });

  it("stays quiet on short human texts", () => {
    expect(m.short).toBeDefined();
    expect(m.short!.fpr).toBeLessThanOrEqual(0.08);
  });

  it("the tuning split passes the same product promise", () => {
    const t = measure(tuning);
    expect(t.fprHigh).toBeLessThanOrEqual(0.03);
    expect(t.fpr).toBeLessThanOrEqual(0.08);
    expect(t.auc).toBeGreaterThanOrEqual(0.85);
  });
});
