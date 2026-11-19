import { describe, expect, it } from "vitest";
import { AUTO_CORRECT_TABLE, matchAutoCorrect, matchDoubleSpace } from "../../src/content/autocorrect/table";

describe("matchAutoCorrect", () => {
  it("matches a just-completed typo, span excluding the boundary", () => {
    expect(matchAutoCorrect("I recieve teh ")).toEqual({ start: 10, end: 13, replacement: "the", kind: "typo" });
  });

  it("preserves the writer's capitalization but never all-caps", () => {
    expect(matchAutoCorrect("Teh ")).toEqual({ start: 0, end: 3, replacement: "The", kind: "typo" });
    expect(matchAutoCorrect("We use TEH at ")).toBeNull();
  });

  it("fixes the lone lowercase i", () => {
    expect(matchAutoCorrect("i ")).toEqual({ start: 0, end: 1, replacement: "I", kind: "typo" });
    // An already-capitalized "I" is not an edit.
    expect(matchAutoCorrect("I think ")).toBeNull();
  });

  it("waits for the boundary", () => {
    expect(matchAutoCorrect("I recieve teh")).toBeNull();
  });

  it("does not touch unknown or valid words, or mid-word letters", () => {
    expect(matchAutoCorrect("I support Benfica ")).toBeNull();
    expect(matchAutoCorrect("at the meeting ")).toBeNull(); // mid-sentence "the" stays lowercase
    expect(matchAutoCorrect("steh ")).toBeNull();
    expect(matchAutoCorrect("company's ")).toBeNull();
  });

  it("multi-character fixes survive as replacements", () => {
    expect(matchAutoCorrect("that is alot ")).toEqual({ start: 8, end: 12, replacement: "a lot", kind: "typo" });
    expect(matchAutoCorrect("we beleive ")).toEqual({ start: 3, end: 10, replacement: "believe", kind: "typo" });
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

describe("matchAutoCorrect — sentence-start capitalization", () => {
  it("capitalizes curated starters at a sentence start and the start of the text", () => {
    expect(matchAutoCorrect("hello. this ")).toEqual({ start: 7, end: 11, replacement: "This", kind: "case" });
    expect(matchAutoCorrect("the ")).toEqual({ start: 0, end: 3, replacement: "The", kind: "case" });
    expect(matchAutoCorrect("we won. the ")).toEqual({ start: 8, end: 11, replacement: "The", kind: "case" });
    expect(matchAutoCorrect("line one\nthe ")).toEqual({ start: 9, end: 12, replacement: "The", kind: "case" });
    expect(matchAutoCorrect("wait! how ")).toEqual({ start: 6, end: 9, replacement: "How", kind: "case" });
  });

  it("never capitalizes mid-sentence words, non-starters, or lowercase brands", () => {
    expect(matchAutoCorrect("I know the answer ")).toBeNull();
    expect(matchAutoCorrect("I love my iphone ")).toBeNull();
    expect(matchAutoCorrect("we shop on ebay ")).toBeNull();
    expect(matchAutoCorrect("the first word ")).toBeNull(); // "first" is not a starter
  });

  it("a period after an abbreviation does not start a sentence", () => {
    expect(matchAutoCorrect("e.g. the docs say ")).toBeNull();
    expect(matchAutoCorrect("vs. the other one ")).toBeNull();
    expect(matchAutoCorrect("etc. the rest ")).toBeNull();
    expect(matchAutoCorrect("J. the initial ")).toBeNull();
  });

  it("a digit before the period is a numbered list — a new sentence", () => {
    expect(matchAutoCorrect("2. the ")).toEqual({ start: 3, end: 6, replacement: "The", kind: "case" });
  });

  it("only lowercases are capitalized — an already-correct or all-caps word is never touched", () => {
    expect(matchAutoCorrect("hello. This ")).toBeNull();
    expect(matchAutoCorrect("hello. THIS ")).toBeNull();
  });
});

describe("matchDoubleSpace", () => {
  it("collapses a just-typed second space", () => {
    expect(matchDoubleSpace("hello  ")).toEqual({ start: 5, end: 7, replacement: " ", kind: "space" });
    expect(matchDoubleSpace("one.  ")).toEqual({ start: 4, end: 6, replacement: " ", kind: "space" });
  });

  it("waits for the second space and never touches indentation or newlines", () => {
    expect(matchDoubleSpace("hello ")).toBeNull();
    expect(matchDoubleSpace("  ")).toBeNull(); // leading indentation at start of text
    expect(matchDoubleSpace("hi\n  ")).toBeNull(); // indentation after a newline
    expect(matchDoubleSpace("hi\n\n")).toBeNull(); // paragraph break, not spaces
  });
});
