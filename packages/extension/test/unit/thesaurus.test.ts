import { describe, expect, it } from "vitest";
import { lookupSynonyms, matchForm, synonymsFor, THESAURUS } from "../../src/content/synonyms/thesaurus";

describe("lookupSynonyms", () => {
  it("finds curated headwords", () => {
    expect(lookupSynonyms("good")).not.toBeNull();
    expect(lookupSynonyms("good")!.groups[0].words).toContain("excellent");
  });

  it("is case-insensitive", () => {
    expect(lookupSynonyms("Good")).not.toBeNull();
  });

  it("resolves inflected forms to their base entry", () => {
    expect(lookupSynonyms("ideas")).not.toBeNull();
    expect(lookupSynonyms("running")).not.toBeNull();
    expect(lookupSynonyms("walked")).not.toBeNull();
    expect(lookupSynonyms("mistakes")).not.toBeNull();
    expect(lookupSynonyms("stories")).not.toBeNull();
  });

  it("returns null for punctuation, short tokens and unknown words", () => {
    expect(lookupSynonyms("")).toBeNull();
    expect(lookupSynonyms("a")).toBeNull();
    expect(lookupSynonyms("don't")).toBeNull(); // allowed shape, just not curated
    expect(lookupSynonyms("qqqq")).toBeNull();
    expect(lookupSynonyms("23 skidoo")).toBeNull();
  });

  it("every curated entry has at least three words", () => {
    for (const [word, groups] of Object.entries(THESAURUS)) {
      expect(word, word).toMatch(/^[a-z]+$/);
      for (const g of groups) {
        expect(g.words.length, word).toBeGreaterThanOrEqual(4);
        expect(new Set(g.words).size, word).toBe(g.words.length); // no dupes inside a group
      }
    }
  });
});

describe("matchForm", () => {
  it("copies plural -s onto the synonym", () => {
    expect(matchForm("idea", "ideas")).toBe("ideas");
    expect(matchForm("problem", "issues")).toBe("problems");
  });

  it("copies -es after sibilants", () => {
    expect(matchForm("box", "boxes")).toBe("boxes");
    expect(matchForm("church", "churches")).toBe("churches");
  });

  it("copies -ing with e-dropping", () => {
    expect(matchForm("race", "racing")).toBe("racing");
    expect(matchForm("sprint", "running")).toBe("sprinting");
  });

  it("copies -ed with e-merging", () => {
    expect(matchForm("race", "raced")).toBe("raced");
    expect(matchForm("stroll", "walked")).toBe("strolled");
  });

  it("copies comparatives and superlatives with e-dropping and CVC doubling", () => {
    expect(matchForm("large", "bigger")).toBe("larger");
    expect(matchForm("large", "biggest")).toBe("largest");
    expect(matchForm("big", "bigger")).toBe("bigger");
    expect(matchForm("quick", "faster")).toBe("quicker");
  });

  it("returns the base unchanged when the template is the base", () => {
    expect(matchForm("huge", "huge")).toBe("huge");
  });
});

describe("synonymsFor", () => {
  it("returns case-matched replacements for a base word", () => {
    expect(synonymsFor("good")).toContain("excellent");
    expect(synonymsFor("Good")).toContain("Excellent");
    expect(synonymsFor("GOOD")).toContain("EXCELLENT");
  });

  it("inflects replacements to match the clicked form", () => {
    expect(synonymsFor("ideas")).toContain("notions");
    expect(synonymsFor("running")).toContain("sprinting");
    expect(synonymsFor("walked")).toContain("strolled");
  });

  it("never offers the clicked word itself and caps the list", () => {
    expect(synonymsFor("good")).not.toContain("good");
    expect(synonymsFor("good", 8).length).toBeLessThanOrEqual(8);
  });

  it("returns [] for unknown words", () => {
    expect(synonymsFor("qqqq")).toEqual([]);
  });
});
