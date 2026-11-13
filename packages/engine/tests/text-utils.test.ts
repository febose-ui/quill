import { describe, expect, it } from "vitest";
import {
  computeStats,
  countWords,
  isInDictionary,
  resolveExactOffset,
  splitParagraphs,
} from "../src/utils/text.js";

describe("text utilities & UTF-16 emoji offsets", () => {
  it("splits paragraphs preserving exact UTF-16 offsets around emojis", () => {
    const text = "First 🚀 paragraph.\n\nSecond 👨‍👩‍👧‍👦 paragraph!\nThird café line.";
    const paras = splitParagraphs(text);
    expect(paras).toHaveLength(3);
    for (const p of paras) {
      expect(text.slice(p.start, p.end)).toBe(p.text);
    }
    expect(paras[1].text).toBe("Second 👨‍👩‍👧‍👦 paragraph!");
    expect(paras[2].text).toBe("Third café line.");
  });

  it("counts words and computes readability stats accurately", () => {
    expect(computeStats("")).toEqual({
      words: 0,
      readingTimeSec: 0,
      readability: 100,
    });
    expect(countWords("Hello 🚀 world, it's a test-case!")).toBe(5);
    const s = computeStats(
      "The cat sat on the mat. It was a sunny day and the dog ran fast.",
    );
    expect(s.words).toBe(16);
    expect(s.readingTimeSec).toBeGreaterThanOrEqual(1);
    expect(s.readability).toBeGreaterThanOrEqual(0);
    expect(s.readability).toBeLessThanOrEqual(100);
  });

  it("matches personal dictionary entries case-insensitively and handles possessives", () => {
    const dict = new Set(["cliproxyapi", "rakazo"]);
    expect(isInDictionary("CLIProxyAPI", dict)).toBe(true);
    expect(isInDictionary("Rakazo's", dict)).toBe(true);
    expect(isInDictionary("Rakazo’s", dict)).toBe(true);
    expect(isInDictionary("unrelated", dict)).toBe(false);
  });

  it("resolves exact offsets with UTF-16 emojis and drops ambiguous/missing spans", () => {
    const text = "Hey 👍🏽 team, we should utilize better tools today. Also utilize simplicity.";
    const idx = text.indexOf("better tools");
    expect(resolveExactOffset(text, "better tools", idx, idx + 12)).toEqual({
      start: idx,
      end: idx + 12,
    });
    // Slightly drifted AI hint still resolves nearest exact occurrence
    expect(resolveExactOffset(text, "utilize", 10)).toEqual({
      start: text.indexOf("utilize"),
      end: text.indexOf("utilize") + 7,
    });
    // Ambiguous without hint -> null
    expect(resolveExactOffset(text, "utilize")).toBeNull();
    // Non-existent -> null
    expect(resolveExactOffset(text, "nonexistent phrase")).toBeNull();
  });
});
