import { expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.js";
import {
  SPLICES,
  CLEAN_BOUNDARIES,
} from "../evals/tuning/clause-boundaries.js";
for (const text of SPLICES)
  it(`repairs ${text}`, () => {
    const hit = runStyleRules({ text }).find((s) => s.title === "Comma splice");
    expect(hit).toBeDefined();
    expect(text.slice(hit!.start, hit!.end)).toBe(hit!.original);
    expect(hit!.replacements[0]).toContain("; ");
  });
for (const text of CLEAN_BOUNDARIES)
  it(`preserves ${text}`, () => {
    expect(runStyleRules({ text })).toEqual([]);
  });
