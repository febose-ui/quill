import { describe, expect, it } from "vitest";
import { TUNING_USAGE, TUNING_USAGE_CLEAN } from "../evals/tuning/usage.js";
import { runStyleRules } from "../src/rules/style-rules.js";
import { USAGE_RULES } from "../src/rules/usage-rules.js";

describe("tuning accuracy: usage rules", () => {
  it.each(TUNING_USAGE)("corrects $text", ({ text, errors }) => {
    const [error] = errors;
    const suggestions = runStyleRules({ text });
    expect(suggestions).toHaveLength(1);
    const [hit] = suggestions;
    expect(text.slice(hit.start, hit.end)).toBe(hit.original);
    expect(text.slice(0, hit.start) + hit.replacements[0] + text.slice(hit.end)).toBe(
      text.slice(0, error.start) + error.fix + text.slice(error.end),
    );
  });

  it.each(TUNING_USAGE_CLEAN)("leaves $text alone", ({ text }) => {
    expect(runStyleRules({ text })).toEqual([]);
  });

  it("has a tuning sentence for every rule", () => {
    const unused = USAGE_RULES.filter(
      (rule) => !TUNING_USAGE.some(({ text }) => text.search(rule.pattern) >= 0),
    );
    expect(unused.map((rule) => rule.id)).toEqual([]);
  });

  it("leaves quoted mistakes alone", () => {
    expect(runStyleRules({ text: 'He wrote, "One of my cousins are moving abroad."' })).toEqual([]);
  });
});
