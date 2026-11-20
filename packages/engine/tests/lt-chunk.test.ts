import { describe, expect, it } from "vitest";
import {
  MAX_LT_REQUEST_CHARS,
  buildLtRequests,
  splitOversizedParagraph,
} from "../src/utils/lt-chunk.js";
import type { TextParagraph } from "../src/utils/text.js";

function para(index: number, text: string): TextParagraph {
  return { index, text, start: 0, end: text.length };
}

describe("splitOversizedParagraph", () => {
  it("returns the paragraph unchanged when it fits", () => {
    const out = splitOversizedParagraph("Hello there. General Kenobi!", 100);
    expect(out).toEqual([{ text: "Hello there. General Kenobi!", start: 0 }]);
  });

  it("cuts at sentence boundaries and preserves exact offsets", () => {
    const sentence = "The quick brown fox jumps over the lazy dog. ";
    const text = sentence.repeat(10_000); // ~440k chars, no line breaks
    const max = 190_000;
    const out = splitOversizedParagraph(text, max);
    expect(out.length).toBeGreaterThan(1);
    for (const c of out) {
      expect(c.text.length).toBeLessThanOrEqual(max);
      // The chunk text is an exact slice of the original at its offset.
      expect(text.slice(c.start, c.start + c.text.length)).toBe(c.text);
    }
    // Every cut lands right after a sentence ender (the last chunk is the
    // remainder and is exempt).
    for (const c of out.slice(0, -1)) {
      expect(c.text.endsWith(".")).toBe(true);
    }
    // Concatenation is the identity — nothing lost or duplicated.
    expect(out.map((c) => c.text).join("")).toBe(text);
  });

  it("falls back to a whitespace cut when there are no sentence enders", () => {
    const text = `${"word ".repeat(50_000)}end`; // ~250k chars, no punctuation
    const max = 190_000;
    const out = splitOversizedParagraph(text, max);
    expect(out.length).toBe(2);
    for (const c of out) {
      expect(text.slice(c.start, c.start + c.text.length)).toBe(c.text);
    }
    expect(out.map((c) => c.text).join("")).toBe(text);
  });

  it("hard-cuts pathological text with no break at all", () => {
    const text = "x".repeat(500_000);
    const max = 190_000;
    const out = splitOversizedParagraph(text, max);
    expect(out.length).toBe(3);
    expect(out.map((c) => c.text).join("")).toBe(text);
    for (const c of out) {
      expect(c.text.length).toBeLessThanOrEqual(max);
    }
  });
});

describe("buildLtRequests", () => {
  it("returns no requests for no paragraphs", () => {
    expect(buildLtRequests([])).toEqual([]);
  });

  it("packs normal paragraphs into one request under the cap", () => {
    const paras = [para(0, "One."), para(1, "Two."), para(2, "Three.")];
    const reqs = buildLtRequests(paras);
    expect(reqs).toHaveLength(1);
    expect(reqs[0].text).toBe("One.\n\nTwo.\n\nThree.");
    for (const u of reqs[0].units) {
      expect(u.isWholePara).toBe(true);
      expect(u.offsetInPara).toBe(0);
    }
  });

  it("splits oversized paragraphs into sentence-aligned chunk units", () => {
    const big = "I recieve teh letter today. ".repeat(10_000); // ~280k chars
    const paras = [para(0, "Small intro."), para(1, big)];
    const reqs = buildLtRequests(paras);
    expect(reqs.length).toBeGreaterThan(1);
    for (const r of reqs) {
      expect(r.text.length).toBeLessThanOrEqual(MAX_LT_REQUEST_CHARS);
    }
    const introUnit = reqs[0].units.find((u) => u.paraIndex === 0);
    expect(introUnit?.isWholePara).toBe(true);
    const bigUnits = reqs.flatMap((r) => r.units).filter(
      (u) => u.paraIndex === 1,
    );
    expect(bigUnits.length).toBeGreaterThan(1);
    expect(bigUnits.every((u) => !u.isWholePara)).toBe(true);
    // Unit offsets reproduce the original paragraph exactly.
    expect(
      bigUnits
        .slice()
        .sort((a, b) => a.offsetInPara - b.offsetInPara)
        .map((u) => u.text)
        .join(""),
    ).toBe(big);
    // A request's unit spans partition its joined text.
    for (const r of reqs) {
      for (const u of r.units) {
        expect(r.text.slice(u.relStart, u.relEnd)).toBe(u.text);
      }
    }
  });

  it("never lets a joined batch exceed the cap", () => {
    const paras = Array.from({ length: 60 }, (_, i) =>
      para(i, `${"sentence ".repeat(1_000)}${i}`),
    ); // ~9k chars each, 540k total
    const reqs = buildLtRequests(paras);
    expect(reqs.length).toBeGreaterThan(1);
    for (const r of reqs) {
      expect(r.text.length).toBeLessThanOrEqual(MAX_LT_REQUEST_CHARS);
    }
    const seen = new Set<number>();
    for (const r of reqs) for (const u of r.units) seen.add(u.paraIndex);
    expect(seen.size).toBe(paras.length);
  });
});
