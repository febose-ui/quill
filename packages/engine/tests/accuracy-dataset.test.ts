import { describe, expect, it } from "vitest";
import {
  CLEAN_NEGATIVE_CONTROLS,
  EVAL_DATASET,
  EXPANDED_ACCURACY_ITEMS,
  type EvalGenre,
} from "../evals/dataset.js";
import { runStyleRules } from "../src/rules/style-rules.js";
import { runDocumentContextRules } from "../src/rules/document-context.js";

describe("accuracy: eval dataset integrity", () => {
  it("has grown past 204 items and spans all five genres", () => {
    expect(EVAL_DATASET.length).toBeGreaterThan(204);
    expect(EXPANDED_ACCURACY_ITEMS.length).toBeGreaterThanOrEqual(60);
    const genres = new Set<EvalGenre>(EVAL_DATASET.map((i) => i.genre));
    expect([...genres].sort()).toEqual(["cover_letter", "email", "essay", "slack", "tweet"]);
  });

  it("has unique ids and every expected target present in the text", () => {
    const ids = new Set<string>();
    for (const item of EVAL_DATASET) {
      expect(ids.has(item.id), `duplicate id ${item.id}`).toBe(false);
      ids.add(item.id);
      for (const ef of item.expectedFixes) {
        expect(item.text.includes(ef.target), `${item.id}: '${ef.target}' not in text`).toBe(true);
      }
    }
  });

  it("covers grammar, spelling, punctuation, agreement, word choice, clarity, tone and essay writing", () => {
    const ids = EXPANDED_ACCURACY_ITEMS.map((i) => i.id);
    for (const prefix of ["acc-spell", "acc-gram", "acc-punct", "acc-clar", "acc-tone", "acc-eng", "acc-essay", "acc-clean"]) {
      expect(ids.some((id) => id.startsWith(prefix)), `missing ${prefix} items`).toBe(true);
    }
  });

  it("leaves every clean negative control untouched by local rules (no false alarms)", () => {
    const offenders: string[] = [];
    for (const item of [...CLEAN_NEGATIVE_CONTROLS, ...EXPANDED_ACCURACY_ITEMS.filter((i) => i.expectedFixes.length === 0)]) {
      const found = [
        ...runStyleRules({ text: item.text, goals: item.goals, dictionary: [] }),
        ...runDocumentContextRules({ text: item.text }),
      ];
      if (found.length) offenders.push(`${item.id}: ${found.map((s) => s.original).join(", ")}`);
    }
    expect(offenders).toEqual([]);
  });
});
