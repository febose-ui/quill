import { describe, expect, it } from "vitest";
import {
  dropProtected,
  findProtectedSpans,
  intersectsProtected,
} from "../src/utils/protected-spans.js";

const spanOf = (text: string, needle: string): { start: number; end: number } => {
  const start = text.indexOf(needle);
  if (start < 0) throw new Error(`needle not found: ${needle}`);
  return { start, end: start + needle.length };
};

describe("findProtectedSpans", () => {
  it("protects straight double-quoted runs", () => {
    const text = 'She wrote "I definately wont forget this" in her diary.';
    const spans = findProtectedSpans(text);
    const q = spanOf(text, "I definately wont forget this");
    expect(intersectsProtected(q.start - 1, q.end + 1, spans)).toBe(true);
    // The surrounding sentence stays checkable.
    const after = spanOf(text, "in her diary");
    expect(intersectsProtected(after.start, after.end, spans)).toBe(false);
  });

  it("protects curly double quotes, including across lines", () => {
    const text = "The author said “this is\nthe main claim” and moved on.";
    const spans = findProtectedSpans(text);
    const inner = spanOf(text, "this is\nthe main claim");
    expect(intersectsProtected(inner.start, inner.end, spans)).toBe(true);
  });

  it("protects single-quoted runs but never pairs word-internal apostrophes", () => {
    const text = "He said 'the goverment is slow' and everyone heard it.";
    const spans = findProtectedSpans(text);
    const q = spanOf(text, "the goverment is slow");
    expect(intersectsProtected(q.start - 1, q.end + 1, spans)).toBe(true);

    const prose = "She can't say he won't try, it's fine, they're ready.";
    const noSpans = findProtectedSpans(prose);
    expect(noSpans.filter((s) => s.reason === "quotation")).toEqual([]);
  });

  it("protects curly single quotes", () => {
    const text = "The term ‘recieve’ is discussed in chapter three.";
    const spans = findProtectedSpans(text);
    const q = spanOf(text, "recieve");
    expect(intersectsProtected(q.start, q.end, spans)).toBe(true);
  });

  it("protects a short quoted word used as a word", () => {
    const text = 'See "recieve" in chapter three, where the author misspells it.';
    const spans = findProtectedSpans(text);
    const q = spanOf(text, "recieve");
    expect(intersectsProtected(q.start, q.end, spans)).toBe(true);
  });

  it("protects reference-list sections to the first blank line", () => {
    const text = [
      "My essay ends here.",
      "",
      "References",
      "Smith, J. (2020). Teh Case for Slower News. Example Press.",
      "Wierd, A. (2019). goverment Methods. Journal of Example Studies.",
      "",
      "After the list, checking resumes and teh mistakes matter again.",
    ].join("\n");
    const spans = findProtectedSpans(text);
    expect(intersectsProtected(...Object.values(spanOf(text, "Teh Case")) as [number, number], spans)).toBe(true);
    expect(intersectsProtected(...Object.values(spanOf(text, "goverment Methods")) as [number, number], spans)).toBe(true);
    expect(intersectsProtected(...Object.values(spanOf(text, "My essay ends here")) as [number, number], spans)).toBe(false);
    expect(intersectsProtected(...Object.values(spanOf(text, "teh mistakes")) as [number, number], spans)).toBe(false);
  });

  it("accepts 'Works Cited:' and 'Bibliography' headings", () => {
    for (const heading of ["Works Cited", "Bibliography:", "Sources"]) {
      const text = `${heading}\nAnon. (2021). A Referenced Titile Here.\n`;
      const spans = findProtectedSpans(text);
      expect(intersectsProtected(...Object.values(spanOf(text, "Titile")) as [number, number], spans)).toBe(true);
    }
  });

  it("does not treat prose mentioning the word 'references' as a list", () => {
    const text = "This paragraph mentions references casually and teh mistakes still count.";
    const spans = findProtectedSpans(text);
    expect(intersectsProtected(...Object.values(spanOf(text, "teh")) as [number, number], spans)).toBe(false);
  });

  it("a stray quote does not disable checking for the rest of the document", () => {
    const text = [
      'He opened a quote "but never closed it in this paragraph.',
      "",
      "The next paragraph has a real mistake teh cat sat here.",
    ].join("\n");
    const spans = findProtectedSpans(text);
    expect(intersectsProtected(...Object.values(spanOf(text, "teh")) as [number, number], spans)).toBe(false);
  });

  it("keeps inch/second marks from opening spans", () => {
    const text = "The board is 6'2\" long and teh carpenter agreed.";
    const spans = findProtectedSpans(text);
    expect(spans.filter((s) => s.reason === "quotation")).toEqual([]);
  });
});

describe("dropProtected", () => {
  it("removes suggestions inside quotes and keeps the rest", () => {
    const text = 'She wrote "I definately wont forget this" and teh diary closed.';
    const spans = findProtectedSpans(text);
    const inside = spanOf(text, "definately");
    const outside = spanOf(text, "teh");
    const kept = dropProtected(
      [
        { ...inside, id: "a" },
        { ...outside, id: "b" },
      ],
      spans,
    );
    expect(kept.map((k) => k.id)).toEqual(["b"]);
  });

  it("passes through objects without numeric offsets", () => {
    const kept = dropProtected([{ id: "x" }], findProtectedSpans("References\nx"));
    expect(kept).toEqual([{ id: "x" }]);
  });
});
