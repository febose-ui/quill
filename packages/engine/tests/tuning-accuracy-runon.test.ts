import { describe, expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.js";
import {
  TUNING_RUNON,
  TUNING_RUNON_CLEAN,
} from "../evals/tuning/targeted-runon.js";
import type { V2Item } from "../evals/heldout-v2/types.js";

/**
 * Precision gate: the new narrow comma-splice rule must fire on its tuning
 * positive, and NO clean near-miss may be flagged by any style rule.
 */
describe("tuning accuracy: targeted comma-splice rule", () => {
  for (const item of TUNING_RUNON as V2Item[]) {
    it(`fires on positive ${item.id}`, () => {
      const sugs = runStyleRules({ text: item.text });
      expect(item.errors.length, `${item.id}: expected a [[wrong|fix]] marker`).toBeGreaterThan(0);
      for (const err of item.errors) {
        const hit = sugs.find((s) => s.start <= err.end && s.end >= err.start);
        expect(
          hit,
          `${item.id}: no suggestion covering ${JSON.stringify(err.wrong)} in "${item.text}"`,
        ).toBeDefined();
        expect(item.text.slice(hit!.start, hit!.end)).toBe(hit!.original);
        expect(hit!.original.toLowerCase()).toContain(err.wrong.toLowerCase());
        expect(hit!.category).toBe("correctness");
        expect(hit!.replacements.join(" | ")).toContain(err.fix);
      }
    });
  }

  for (const item of TUNING_RUNON_CLEAN as V2Item[]) {
    it(`does not flag clean near-miss ${item.id}`, () => {
      const sugs = runStyleRules({ text: item.text });
      expect(sugs, `${item.id}: ${sugs.map((s) => s.original).join(", ")}`).toHaveLength(0);
    });
  }
});
