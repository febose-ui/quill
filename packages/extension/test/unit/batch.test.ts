import { describe, expect, it } from "vitest";
import { invertEdits, type BatchEdit } from "../../src/content/inline/batch";

const apply = (text: string, edits: BatchEdit[]) =>
  edits.reduce((t, e) => {
    expect(t.slice(e.start, e.end)).toBe(e.original);
    return t.slice(0, e.start) + e.replacement + t.slice(e.end);
  }, text);

/** Fix `words` in `text` last to first, the way Fix all does. */
function batch(text: string, words: [string, string][]): BatchEdit[] {
  return words
    .map(([original, replacement]) => {
      const start = text.indexOf(original);
      return { start, end: start + original.length, original, replacement };
    })
    .sort((a, b) => b.start - a.start);
}

describe("invertEdits", () => {
  it.each<[string, string, [string, string][]]>([
    ["longer and shorter replacements", "I recieve alot of teh mail.", [["recieve", "receive"], ["alot", "a lot"], ["teh", "the"]]],
    ["deletions", "It was very very good, I think.", [["very ", ""], [", I think", ""]]],
    ["emoji and CJK", "👩‍🎓 teh 日本語 wierd 🇵🇹 alot", [["teh", "the"], ["wierd", "weird"], ["alot", "a lot"]]],
    ["adjacent edits", "tehteh2 end", [["teh", "the"], ["teh2", "the 2"]]],
    ["a double space", "one  two  three", [["one  two", "one two"]]],
  ])("restores the exact text: %s", (_name, before, words) => {
    const edits = batch(before, words);
    const after = apply(before, edits);
    expect(after).not.toBe(before);
    expect(apply(after, invertEdits(edits))).toBe(before);
  });
});
