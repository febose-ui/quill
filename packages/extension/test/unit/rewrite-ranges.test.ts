import { describe, expect, it } from "vitest";
import { fitToSelection, flattenForInput, isRewritable, planInsertBelow, planReplyInsert, relocate, splitByStyle } from "../../src/content/rewrite/ranges";

describe("relocate", () => {
  const text = "Alpha beta gamma. Delta epsilon.";
  it("keeps the original offsets when the text is still there", () => {
    expect(relocate(text, "beta gamma", 6, text.length)).toEqual({ start: 6, end: 16 });
  });
  it("follows text that moved because of an edit before it", () => {
    const now = "PREFIX " + text;
    expect(relocate(now, "beta gamma", 6, text.length)).toEqual({ start: 13, end: 23 });
  });
  it("picks the occurrence nearest the old position", () => {
    const now = "beta gamma ... Alpha XX beta gamma. beta gamma";
    // old start 6, now shifted by 15 chars: the nearest copy is at 24
    expect(relocate(now, "beta gamma", 21, 40)).toEqual({ start: 24, end: 34 });
  });
  it("returns null when the text is gone", () => {
    expect(relocate("Alpha zeta gamma.", "beta gamma", 6, text.length)).toBeNull();
  });
  it("rejects a far-away lookalike that cannot be the same text", () => {
    const now = "x".repeat(500) + "beta gamma";
    // length changed by 0 vs the old text of the same length: a match 500 chars away is not plausible
    expect(relocate(now, "beta gamma", 6, now.length)).toBeNull();
  });
  it("treats NBSP and spaces alike (contenteditable)", () => {
    expect(relocate("Alpha beta gamma.", "beta gamma", 6, 17)).toEqual({ start: 6, end: 16 });
  });
  it("returns null for an empty original", () => {
    expect(relocate(text, "", 0, text.length)).toBeNull();
  });
});

describe("fitToSelection", () => {
  it("keeps the selection's surrounding whitespace and trims the model output", () => {
    expect(fitToSelection(" teh word ", "\nthe word\n")).toBe(" the word ");
    expect(fitToSelection("teh", "the")).toBe("the");
  });
  it("falls back to the original when the output is blank", () => {
    expect(fitToSelection("keep me", "   ")).toBe("keep me");
  });
});

describe("planInsertBelow", () => {
  const text = "Line one has words.\nLine two here.";
  it("puts the result on a new line after the selection's line in multi-line fields", () => {
    expect(planInsertBelow("textarea", text, { start: 5, end: 8 }, " Result ")).toEqual({ start: 19, end: 19, text: "\nResult" });
    expect(planInsertBelow("contenteditable", text, { start: 20, end: 24 }, "R")).toEqual({ start: text.length, end: text.length, text: "\nR" });
  });
  it("does not split a line when the selection already ends with a newline", () => {
    expect(planInsertBelow("textarea", text, { start: 0, end: 20 }, "R")).toEqual({ start: 19, end: 19, text: "\nR" });
  });
  it("appends after the selection with a space in <input>, flattening newlines", () => {
    expect(planInsertBelow("input", "Hello there friend", { start: 0, end: 11 }, "Hi\nyou")).toEqual({ start: 11, end: 11, text: " Hi you" });
    expect(planInsertBelow("input", "Hello there friend", { start: 0, end: 12 }, "Hi")).toEqual({ start: 12, end: 12, text: "Hi" });
  });
});

describe("planReplyInsert", () => {
  it("replaces everything in an empty (or whitespace-only) field", () => {
    expect(planReplyInsert("contenteditable", "\n ", { start: 0, end: 0 }, "Hi,\n\nThanks")).toEqual({ start: 0, end: 2, text: "Hi,\n\nThanks" });
  });
  it("inserts at the caret otherwise", () => {
    expect(planReplyInsert("textarea", "Dear Sam,\n\n-- me", { start: 11, end: 11 }, "Yes!")).toEqual({ start: 11, end: 11, text: "Yes!" });
  });
  it("starts a new line when appending after text without a caret", () => {
    expect(planReplyInsert("textarea", "Dear Sam,", null, "Yes!")).toEqual({ start: 9, end: 9, text: "\nYes!" });
  });
  it("flattens and space-separates for <input>", () => {
    expect(planReplyInsert("input", "ok", { start: 2, end: 2 }, "a\nb")).toEqual({ start: 2, end: 2, text: " a b" });
  });
  it("ignores a stale caret beyond the text", () => {
    expect(planReplyInsert("textarea", "abc", { start: 10, end: 12 }, "X")).toEqual({ start: 3, end: 3, text: "\nX" });
  });
});

describe("small helpers", () => {
  it("isRewritable needs 2 non-space characters", () => {
    expect(isRewritable("a")).toBe(false);
    expect(isRewritable(" a \n")).toBe(false);
    expect(isRewritable("ab")).toBe(true);
    expect(isRewritable("a b")).toBe(true);
  });
  it("flattenForInput joins lines", () => {
    expect(flattenForInput(" one\n\n two \n")).toBe("one two");
  });
});

describe("splitByStyle", () => {
  const text = "Hi. We utilize the new plan in order to ship on time.";
  const edit = { start: 4, end: text.length, text: "We use the new plan to deliver on time." };
  const apply = (edits: { start: number; end: number; text: string }[]) =>
    edits.reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), text);
  it("is one edit for plain text and when lines are added", () => {
    expect(splitByStyle(text, edit, null)).toEqual([edit]);
    const longer = { ...edit, text: "We use it.\nThen we ship." };
    expect(splitByStyle(text, longer, [19])).toEqual([longer]);
  });
  it("makes one edit per run of formatting, last first, and leaves unchanged runs alone", () => {
    const link = text.indexOf("new plan");
    const parts = splitByStyle(text, edit, [link, link + 8]);
    expect(parts).toHaveLength(2);
    expect(parts[0]!.start).toBeGreaterThanOrEqual(link + 8);
    expect(parts[1]!.end).toBeLessThanOrEqual(link);
    expect(apply(parts)).toBe("Hi. We use the new plan to deliver on time.");
  });
});
