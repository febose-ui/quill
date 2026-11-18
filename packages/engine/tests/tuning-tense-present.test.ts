import { describe, expect, it } from "vitest";
import { HELDOUT_V2 } from "../evals/heldout-v2/index.js";
import {
  TUNING_TENSE_PRESENT_CLEAN,
  TUNING_TENSE_PRESENT_POSITIVES,
} from "../evals/tuning/tense-present.js";

describe("tuning: bare simple present (tense-clean set)", () => {
  it("has well-formed positives whose marked span round-trips", () => {
    expect(TUNING_TENSE_PRESENT_POSITIVES.length).toBeGreaterThanOrEqual(3);
    for (const item of TUNING_TENSE_PRESENT_POSITIVES) {
      expect(item.clean).toBe(false);
      expect(item.errors.length).toBe(1);
      const e = item.errors[0]!;
      expect(item.text.slice(e.start, e.end)).toBe(e.wrong);
      expect(e.fix.length).toBeGreaterThan(0);
      // Every positive carries its own past-time evidence in the sentence.
      expect(/yesterday|last week|ago/i.test(item.text)).toBe(true);
    }
  });

  it("clean items are bare simple present with no time markers", () => {
    expect(TUNING_TENSE_PRESENT_CLEAN.length).toBeGreaterThanOrEqual(10);
    for (const item of TUNING_TENSE_PRESENT_CLEAN) {
      expect(item.clean).toBe(true);
      expect(item.errors).toEqual([]);
      expect(/yesterday|last week|\bago\b/i.test(item.text)).toBe(false);
    }
  });

  it("never reuses held-out text exactly (discipline guard)", () => {
    const heldoutTexts = new Set(HELDOUT_V2.map((h) => h.text.trim().toLowerCase()));
    for (const item of [...TUNING_TENSE_PRESENT_CLEAN, ...TUNING_TENSE_PRESENT_POSITIVES]) {
      expect(heldoutTexts.has(item.text.trim().toLowerCase())).toBe(false);
    }
  });
});
