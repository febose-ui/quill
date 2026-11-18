import { describe, expect, it } from "vitest";
import { HELDOUT_V2 } from "../evals/heldout-v2/index.js";
import { runStyleRules } from "../src/rules/style-rules.js";
import {
  TUNING_RUNON2,
  TUNING_RUNON2_CLEAN,
} from "../evals/tuning/targeted-runon2.js";
import type { Goals, Suggestion } from "../src/types.js";

const FORMAL: Goals = {
  audience: "general",
  formality: "formal",
  domain: "academic",
  intent: "inform",
};

const CASUAL: Goals = {
  audience: "general",
  formality: "informal",
  domain: "casual",
  intent: "inform",
};

const overlaps = (item: { errors: Array<{ start: number; end: number }> }, s: Suggestion) =>
  item.errors.some((e) => s.start < e.end && e.start < s.end);

describe("tuning: run-on/fragment recall rules (targeted-runon2)", () => {
  it("every positive is flagged in formal prose", () => {
    expect(TUNING_RUNON2.length).toBeGreaterThanOrEqual(7);
    for (const item of TUNING_RUNON2) {
      const suggestions = runStyleRules({ text: item.text, goals: FORMAL });
      const hit = suggestions.some((s) => overlaps(item, s));
      expect(hit, `positive should be flagged: "${item.text}"`).toBe(true);
    }
  });

  it("no clean near-miss is flagged (formal and casual)", () => {
    for (const item of TUNING_RUNON2_CLEAN) {
      for (const goals of [FORMAL, CASUAL]) {
        const suggestions = runStyleRules({ text: item.text, goals });
        expect(
          suggestions,
          `clean near-miss must stay clean: "${item.text}" (${goals.formality})`,
        ).toHaveLength(0);
      }
    }
  });

  it("the new splice rules are quiet in casual register", () => {
    const text = "The bus was late, we missed the first class.";
    expect(runStyleRules({ text, goals: CASUAL })).toHaveLength(0);
  });

  it("never reuses held-out text exactly (discipline guard)", () => {
    const heldoutTexts = new Set(HELDOUT_V2.map((h) => h.text.trim().toLowerCase()));
    for (const item of [...TUNING_RUNON2, ...TUNING_RUNON2_CLEAN]) {
      expect(heldoutTexts.has(item.text.trim().toLowerCase())).toBe(false);
    }
  });
});
