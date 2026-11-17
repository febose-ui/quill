import { describe, expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.ts";
import { TUNING_TENSE, TUNING_TENSE_CLEAN } from "../evals/tuning/tense.ts";

const goals = {
  audience: "general" as const,
  formality: "neutral" as const,
  domain: "general" as const,
  intent: "inform" as const,
};

describe("tense rules developed on the tuning set only", () => {
  it("fires on every covered tuning positive", () => {
    const covered = TUNING_TENSE.filter((item) => item.id !== "ht-04");
    for (const item of covered) {
      const suggestions = runStyleRules({ text: item.text, goals, dictionary: [] });
      expect(
        suggestions.some((s) => item.errors.some((e) => s.start < e.end && s.end > e.start)),
        `no suggestion for ${item.id}`,
      ).toBe(true);
    }
  });

  it("never flags clean near-miss tense prose", () => {
    for (const item of TUNING_TENSE_CLEAN) {
      expect(runStyleRules({ text: item.text, goals, dictionary: [] }), item.id).toEqual([]);
    }
  });
});
