import { describe, expect, it } from "vitest";
import { computeStats, fleschGradeBand } from "../src/utils/text.js";

describe("per-document stats additions (additive)", () => {
  it("reports the average sentence length and a grade band", () => {
    const text =
      "The survey asked students how they travel to school. Most students walk or take the bus. A smaller group travels by car.";
    const stats = computeStats(text);
    expect(stats.avgSentenceWords).toBeGreaterThan(4);
    expect(stats.avgSentenceWords).toBeLessThan(15);
    expect(["Grade 5", "Grade 6", "Grade 7", "Grades 8-9", "Grades 10-12", "College", "College graduate"])
      .toContain(stats.gradeBand);
  });

  it("keeps empty text minimal (no new fields)", () => {
    const stats = computeStats("");
    expect(stats).toEqual({ words: 0, readingTimeSec: 0, readability: 100 });
    expect(stats.avgSentenceWords).toBeUndefined();
    expect(stats.gradeBand).toBeUndefined();
  });

  it("maps the whole Flesch range to grade bands", () => {
    expect(fleschGradeBand(100)).toBe("Grade 5");
    expect(fleschGradeBand(85)).toBe("Grade 6");
    expect(fleschGradeBand(75)).toBe("Grade 7");
    expect(fleschGradeBand(65)).toBe("Grades 8-9");
    expect(fleschGradeBand(55)).toBe("Grades 10-12");
    expect(fleschGradeBand(40)).toBe("College");
    expect(fleschGradeBand(10)).toBe("College graduate");
  });
});
