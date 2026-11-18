import { describe, expect, it } from "vitest";
import { AUTO_CORRECT_TABLE, matchAutoCorrect } from "../../src/content/autocorrect/table";

describe("matchAutoCorrect", () => {
  it("matches a just-completed typo, span excluding the boundary", () => {
    expect(matchAutoCorrect("I recieve teh ")).toEqual({ start: 10, end: 13, replacement: "the" });
  });

  it("preserves the writer's capitalization but never all-caps", () => {
    expect(matchAutoCorrect("Teh ")).toEqual({ start: 0, end: 3, replacement: "The" });
    expect(matchAutoCorrect("We use TEH at ")).toBeNull();
  });

  it("fixes the lone lowercase i", () => {
    expect(matchAutoCorrect("i ")).toEqual({ start: 0, end: 1, replacement: "I" });
    // An already-capitalized "I" is not an edit.
    expect(matchAutoCorrect("I think ")).toBeNull();
  });

  it("waits for the boundary", () => {
    expect(matchAutoCorrect("I recieve teh")).toBeNull();
  });

  it("does not touch unknown or valid words, or mid-word letters", () => {
    expect(matchAutoCorrect("I support Benfica ")).toBeNull();
    expect(matchAutoCorrect("the meeting ")).toBeNull();
    expect(matchAutoCorrect("steh ")).toBeNull();
    expect(matchAutoCorrect("company's ")).toBeNull();
  });

  it("multi-character fixes survive as replacements", () => {
    expect(matchAutoCorrect("that is alot ")).toEqual({ start: 8, end: 12, replacement: "a lot" });
    expect(matchAutoCorrect("we beleive ")).toEqual({ start: 3, end: 10, replacement: "believe" });
  });

  it("every table entry is applied by the matcher, lowercased", () => {
    for (const [typo] of AUTO_CORRECT_TABLE) {
      const hit = matchAutoCorrect(`x ${typo} `);
      expect(hit, typo).not.toBeNull();
      expect(hit!.start).toBe(2);
      expect(hit!.end).toBe(2 + typo.length);
    }
  });

  it("holds no valid everyday words (precision guard for the table)", () => {
    // Spot-check words that look close to entries but are legitimate.
    for (const word of ["their", "until", "weird", "business", "calendar", "receive", "wiching"]) {
      expect(AUTO_CORRECT_TABLE.has(word), word).toBe(false);
    }
  });
});
