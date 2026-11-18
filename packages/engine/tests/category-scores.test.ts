import { describe, expect, it } from "vitest";
import { computeCategoryScores } from "../src/engine/merge.js";
import type { Suggestion } from "../src/types.js";

let n = 0;
function sug(category: Suggestion["category"]): Suggestion {
  return {
    id: `s${n++}`,
    start: 0,
    end: 1,
    original: "x",
    replacements: ["y"],
    category,
    title: "Test",
    message: "Test message",
    source: "rules",
  };
}

describe("computeCategoryScores", () => {
  it("returns 100 for every category on empty text", () => {
    expect(computeCategoryScores([], 0)).toEqual({
      correctness: 100,
      clarity: 100,
      engagement: 100,
      delivery: 100,
    });
  });

  it("reports 99 for categories with no issues and sub-99 for flagged ones", () => {
    const scores = computeCategoryScores([sug("correctness"), sug("clarity")], 100);
    expect(scores.correctness).toBeLessThan(99);
    expect(scores.clarity).toBeLessThan(99);
    expect(scores.delivery).toBe(99);
    expect(scores.engagement).toBe(99);
  });

  it("drops harder the more suggestions a category has", () => {
    const one = computeCategoryScores([sug("correctness")], 100).correctness;
    const many = computeCategoryScores(
      [sug("correctness"), sug("correctness"), sug("correctness"), sug("correctness"), sug("correctness"), sug("correctness")],
      100,
    ).correctness;
    expect(many).toBeLessThan(one);
    expect(many).toBeGreaterThanOrEqual(30);
  });

  it("keeps short texts from bottoming out (60-word floor like the overall score)", () => {
    const scores = computeCategoryScores([sug("correctness")], 10);
    expect(scores.correctness).toBeGreaterThan(80);
  });

  it("is bounded to [30, 99] once any issue exists", () => {
    const flood = Array.from({ length: 200 }, () => sug("engagement"));
    const scores = computeCategoryScores(flood, 100);
    expect(scores.engagement).toBe(30);
    expect(scores.correctness).toBe(99);
  });
});
