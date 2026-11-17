import { describe, expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.js";
import {
  TUNING_SPELLING,
  TUNING_SPELLING_CLEAN,
} from "../evals/tuning/targeted-spelling.js";
import type { V2Item } from "../evals/heldout-v2/types.js";

/**
 * Precision gate: every targeted spelling rule must fire on its tuning
 * positive, and NO clean near-miss may be flagged. If a clean item is flagged,
 * the rule must be removed or narrowed.
 */
describe("tuning accuracy: targeted spelling rules", () => {
  for (const item of TUNING_SPELLING as V2Item[]) {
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

  for (const item of TUNING_SPELLING_CLEAN as V2Item[]) {
    it(`does not flag clean near-miss ${item.id}`, () => {
      const sugs = runStyleRules({ text: item.text });
      expect(sugs, `${item.id}: ${sugs.map((s) => s.original).join(", ")}`).toHaveLength(0);
    });
  }
});
