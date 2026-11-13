import { describe, expect, it } from "vitest";
import {
  contextKey, docIdFromPath, docTitle, findAllCI, normalizeDocText, occurrenceIndex, parseFindCount, planSelection,
  relocate, truncateForCheck, uniqueQuery, verifyReplacement,
} from "../../src/content/gdocs/text";
import { isGoogleDocsChildFrame } from "../../src/content/context";

const ch = (code: number) => String.fromCharCode(code);
const BOM = ch(0xfeff), NBSP = ch(0xa0), ZWNJ = ch(0x200c), VT = ch(0x0b), ZWSP = ch(0x200b);

describe("normalizeDocText", () => {
  it("strips the BOM and converts CRLF / CR to LF (export format)", () => {
    expect(normalizeDocText(`${BOM}Title\r\nLine one\r\nLine two\r\n`)).toBe("Title\nLine one\nLine two");
    expect(normalizeDocText("a\rb")).toBe("a\nb");
  });
  it("turns Docs' soft line break and NBSP into plain characters", () => {
    expect(normalizeDocText(`one${VT}two`)).toBe("one\ntwo");
    expect(normalizeDocText(`hello${NBSP}world`)).toBe("hello world");
  });
  it("removes zero-width padding used by the HTML renderer", () => {
    expect(normalizeDocText(`${ZWNJ}teh${ZWSP} cat${ZWNJ}`)).toBe("teh cat");
  });
  it("drops trailing whitespace but keeps inner blank lines", () => {
    expect(normalizeDocText("a\n\nb\n\n \n")).toBe("a\n\nb");
  });
});

describe("findAllCI / occurrenceIndex", () => {
  const text = "Teh cat saw teh dog. TEH end.";
  it("finds case-insensitive, non-overlapping matches", () => {
    expect(findAllCI(text, "teh")).toEqual([0, 12, 21]);
    expect(findAllCI("aaaa", "aa")).toEqual([0, 2]);
    expect(findAllCI("abc", "")).toEqual([]);
  });
  it("gives the index of the match at a position", () => {
    expect(occurrenceIndex(text, "teh", 12)).toBe(1);
    expect(occurrenceIndex(text, "teh", 21)).toBe(2);
    expect(occurrenceIndex(text, "teh", 5)).toBe(-1);
  });
  it("keeps offsets right when lower-casing changes string length", () => {
    const t = "İx teh İ teh";
    expect(findAllCI(t, "teh")).toEqual([3, 9]);
  });
});

describe("uniqueQuery / planSelection", () => {
  const text = "I saw teh cat.\nThen teh dog ran.\nteh";
  it("returns the original when it is already unique", () => {
    expect(uniqueQuery("a recieve b", 2, 9)).toEqual({ query: "recieve", qs: 2, qe: 9 });
  });
  it("grows word by word until the window is unique", () => {
    const start = text.indexOf("teh dog");
    const q = uniqueQuery(text, start, start + 3)!;
    expect(q.query).toBe("teh dog");
    expect(text.slice(q.qs, q.qe)).toBe(q.query);
    expect(findAllCI(text, q.query)).toEqual([q.qs]);
  });
  it("never crosses a line break", () => {
    const start = text.lastIndexOf("teh");
    expect(uniqueQuery(text, start, start + 3)).toBeNull();
  });
  it("widens empty or whitespace-only ranges to the neighbouring words", () => {
    const t = "one  two and one  three";
    const q = uniqueQuery(t, 3, 5)!;
    expect(q.query).toBe("one  two");
  });
  it("plans an occurrence step and a unique fallback", () => {
    const start = text.indexOf("teh dog");
    const p = planSelection(text, start, start + 3);
    expect(p.occurrence).toEqual({ query: "teh", index: 1, total: 3 });
    expect(p.contexts[0]?.query).toBe("teh dog");
    // Every fallback window is unique in the text and grows outward.
    for (const w of p.contexts) expect(findAllCI(text, w.query)).toEqual([w.qs]);
    for (let i = 1; i < p.contexts.length; i++) expect(p.contexts[i]!.query.length).toBeGreaterThan(p.contexts[i - 1]!.query.length);
  });
});

describe("relocate", () => {
  const before = "Please recieve teh parcel. teh end.";
  const s = { start: 15, end: 18, original: "teh" };
  it("keeps the same position when nothing changed", () => {
    expect(relocate(before, before, s)).toEqual({ start: 15, end: 18 });
  });
  it("follows an edit before the suggestion", () => {
    const after = "Please do recieve teh parcel. teh end.";
    expect(relocate(before, after, s)).toEqual({ start: 18, end: 21 });
  });
  it("picks the occurrence whose context matches, not just the nearest", () => {
    const after = "teh! Please recieve teh parcel. teh end.";
    expect(relocate(before, after, s)).toEqual({ start: 20, end: 23 });
    const second = { start: 27, end: 30, original: "teh" };
    expect(relocate(before, after, second)).toEqual({ start: 32, end: 35 });
  });
  it("returns null when the text is gone", () => {
    expect(relocate(before, "Please receive the parcel. The end.", s)).toBeNull();
  });
  it("maps zero-length suggestions through edits", () => {
    expect(relocate("abc def", "XX abc def", { start: 3, end: 3, original: "" })).toEqual({ start: 6, end: 6 });
    expect(relocate("abc def", "aXYZf", { start: 3, end: 3, original: "" })).toBeNull();
    expect(relocate("abc def", "abc def!!", { start: 3, end: 3, original: "" })).toEqual({ start: 3, end: 3 });
  });
});

describe("verifyReplacement", () => {
  const before = "I will recieve teh box.";
  it("accepts the exact expected text", () => {
    expect(verifyReplacement(before, "I will recieve the box.", 15, 18, "the")).toBe(true);
  });
  it("accepts when other parts of the document changed too", () => {
    expect(verifyReplacement(before, "Hello. I will recieve the box. More", 15, 18, "the")).toBe(true);
  });
  it("rejects unchanged text and wrong edits", () => {
    expect(verifyReplacement(before, before, 15, 18, "the")).toBe(false);
    expect(verifyReplacement(before, "I will recieve tehthe box.", 15, 18, "the")).toBe(false);
  });
});

describe("misc", () => {
  it("parses Docs' match counter", () => {
    expect(parseFindCount("2 of 5")).toEqual({ current: 2, total: 5 });
    expect(parseFindCount(" 0 of 0 ")).toEqual({ current: 0, total: 0 });
    expect(parseFindCount("3/7")).toEqual({ current: 3, total: 7 });
    expect(parseFindCount("")).toBeNull();
    expect(parseFindCount("No results")).toBeNull();
  });
  it("reads the doc id and account prefix from the path", () => {
    expect(docIdFromPath("/document/d/abc_D-1/edit")).toEqual({ id: "abc_D-1", prefix: "/document" });
    expect(docIdFromPath("/document/u/1/d/XYZ/edit?tab=t.0")).toEqual({ id: "XYZ", prefix: "/document/u/1" });
    expect(docIdFromPath("/spreadsheets/d/XYZ/edit")).toBeNull();
  });
  it("cleans the title", () => {
    expect(docTitle("Plan - Google Docs")).toBe("Plan");
    expect(docTitle(" - Google Docs")).toBe("Untitled document");
  });
  it("truncates long text at a word boundary", () => {
    const t = "word ".repeat(100);
    const r = truncateForCheck(t, 52);
    expect(r.truncated).toBe(true);
    expect(r.text.length).toBeLessThanOrEqual(52);
    expect(r.text.endsWith("word")).toBe(true);
    expect(truncateForCheck("short", 52)).toEqual({ text: "short", truncated: false });
  });
  it("builds dismissal keys that ignore edits elsewhere", () => {
    const a = "Words before it: Hello teh world";
    const b = "Intro. Words before it: Hello teh world";
    expect(contextKey(a, 23, 26)).toBe(contextKey(b, 30, 33));
    expect(contextKey(a, 23, 26)).not.toBe(contextKey("Other context teh world", 14, 17));
  });
});

describe("isGoogleDocsChildFrame", () => {
  const docsTop = { location: { hostname: "docs.google.com", pathname: "/document/d/X/edit" } } as unknown as Window;
  const frame = (top: unknown, frameElement: unknown = null) => ({ top, frameElement }) as unknown as Window;
  const el = (cls: string) => ({ classList: { contains: (c: string) => c === cls } });

  it("is false in the top frame", () => {
    const w = { frameElement: null } as unknown as Window & { top: Window };
    w.top = w;
    expect(isGoogleDocsChildFrame(w)).toBe(false);
  });
  it("is true for Docs' text-event iframe and for any frame under a Docs document", () => {
    expect(isGoogleDocsChildFrame(frame({ get location(): never { throw new Error("x-origin"); } }, el("docs-texteventtarget-iframe")))).toBe(true);
    expect(isGoogleDocsChildFrame(frame(docsTop))).toBe(true);
  });
  it("is false for frames under other pages, including cross-origin tops", () => {
    expect(isGoogleDocsChildFrame(frame({ location: { hostname: "mail.google.com", pathname: "/mail/u/0/" } }))).toBe(false);
    expect(isGoogleDocsChildFrame(frame({ location: { hostname: "docs.google.com", pathname: "/spreadsheets/d/X" } }))).toBe(false);
    expect(isGoogleDocsChildFrame(frame({ get location(): never { throw new Error("x-origin"); } }))).toBe(false);
  });
});
