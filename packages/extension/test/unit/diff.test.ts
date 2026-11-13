import { describe, expect, it } from "vitest";
import { diffText, shiftSuggestions, validSuggestions } from "../../src/content/adapters/diff";

type S = { id: string; start: number; end: number; original: string };
const sug = (text: string, word: string, nth = 0): S => {
  let i = -1;
  for (let k = 0; k <= nth; k++) i = text.indexOf(word, i + 1);
  if (i < 0) throw new Error(`${word} not in ${text}`);
  return { id: `${word}@${i}`, start: i, end: i + word.length, original: word };
};
/** Apply an edit and shift: the common path in the inline module. */
const edit = (before: string, after: string, list: S[]) => {
  const d = diffText(before, after);
  if (!d) return list;
  return shiftSuggestions(list, d, after);
};

describe("diffText", () => {
  it("returns null for equal strings", () => {
    expect(diffText("same", "same")).toBeNull();
    expect(diffText("", "")).toBeNull();
  });
  it("finds an insertion", () => {
    expect(diffText("helo world", "hello world")).toEqual({ start: 3, oldEnd: 3, newEnd: 4 });
  });
  it("finds a deletion", () => {
    expect(diffText("hello  world", "hello world")).toEqual({ start: 6, oldEnd: 7, newEnd: 6 });
  });
  it("finds a replacement", () => {
    expect(diffText("I recieve mail", "I receive mail")).toEqual({ start: 5, oldEnd: 7, newEnd: 7 }); // "ie" -> "ei"
  });
  it("handles edits at both ends and from/to empty", () => {
    expect(diffText("abc", "xabc")).toEqual({ start: 0, oldEnd: 0, newEnd: 1 });
    expect(diffText("abc", "abcx")).toEqual({ start: 3, oldEnd: 3, newEnd: 4 });
    expect(diffText("", "abc")).toEqual({ start: 0, oldEnd: 0, newEnd: 3 });
    expect(diffText("abc", "")).toEqual({ start: 0, oldEnd: 3, newEnd: 0 });
  });
  it("is unambiguous for repeated characters (prefix wins)", () => {
    // Typing "a" into "aa": the minimal edit is reported at the end of the common prefix.
    expect(diffText("aa", "aaa")).toEqual({ start: 2, oldEnd: 2, newEnd: 3 });
  });
  it("never splits a surrogate pair (emoji sharing a high surrogate)", () => {
    // 😁 (D83D DE01) and 😂 (D83D DE02) share their first code unit.
    const d = diffText("😀😁", "😀😂😁")!;
    expect(d).toEqual({ start: 2, oldEnd: 2, newEnd: 4 });
    expect("😀😂😁".slice(d.start, d.newEnd)).toBe("😂");
    const r = diffText("a😀b", "a😁b")!;
    expect(r).toEqual({ start: 1, oldEnd: 3, newEnd: 3 });
    // Same low surrogate, different high surrogate: the end widens to the whole pair.
    const e = diffText("😀", "🨀")!;
    expect(e).toEqual({ start: 0, oldEnd: 2, newEnd: 2 });
  });
  it("applying the diff reproduces the new string", () => {
    const pairs: [string, string][] = [["teh cat", "the cat"], ["a😀b", "a😀😀b"], ["x\ny", "x\n\ny"], ["abc", "abd"], ["Hello", "Hello there"]];
    for (const [a, b] of pairs) {
      const d = diffText(a, b)!;
      expect(a.slice(0, d.start) + b.slice(d.start, d.newEnd) + a.slice(d.oldEnd)).toBe(b);
    }
  });
});

describe("shiftSuggestions", () => {
  const text = "Teh cat will recieve alot of mail";
  const all = () => [sug(text, "Teh"), sug(text, "recieve"), sug(text, "alot")];

  it("shifts suggestions after an insertion and keeps ones before it", () => {
    const after = "Teh cat will now recieve alot of mail";
    const out = edit(text, after, all());
    expect(out.map((s) => after.slice(s.start, s.end))).toEqual(["Teh", "recieve", "alot"]);
    expect(out.map((s) => s.id)).toEqual(all().map((s) => s.id)); // ids survive shifts
  });
  it("shifts suggestions back after a deletion", () => {
    const after = "Teh cat recieve alot of mail";
    expect(edit(text, after, all()).map((s) => after.slice(s.start, s.end))).toEqual(["Teh", "recieve", "alot"]);
  });
  it("drops a suggestion whose text was edited", () => {
    const after = "Teh cat will receive alot of mail";
    expect(edit(text, after, all()).map((s) => s.original)).toEqual(["Teh", "alot"]);
  });
  it("drops a suggestion when typing directly after the word (the word changed)", () => {
    const after = "Teh cat will recieves alot of mail";
    expect(edit(text, after, all()).map((s) => s.original)).toEqual(["Teh", "alot"]);
  });
  it("keeps a suggestion when typing a space or punctuation right after it", () => {
    for (const ch of [" ", ",", "."]) {
      const after = text.replace("recieve", "recieve" + ch);
      expect(edit(text, after, all()).map((s) => s.original)).toEqual(["Teh", "recieve", "alot"]);
    }
  });
  it("drops a suggestion when typing directly before the word", () => {
    const after = text.replace("alot", "xalot");
    expect(edit(text, after, all()).map((s) => s.original)).toEqual(["Teh", "recieve"]);
  });
  it("keeps (and shifts) a suggestion when typing a space directly before it", () => {
    const after = text.replace(" alot", "  alot");
    const out = edit(text, after, all());
    expect(out.map((s) => after.slice(s.start, s.end))).toEqual(["Teh", "recieve", "alot"]);
  });
  it("drops suggestions overlapping a replaced span and shifts the rest", () => {
    const after = "Teh cat will get many letters";
    expect(edit(text, after, all()).map((s) => s.original)).toEqual(["Teh"]);
  });
  it("uses UTF-16 offsets: an emoji before a suggestion shifts it by 2", () => {
    const after = "Teh cat 😀 will recieve alot of mail";
    const out = edit(text, after, all());
    expect(out.find((s) => s.original === "recieve")!.start).toBe(sug(text, "recieve").start + 3);
    expect(out.map((s) => after.slice(s.start, s.end))).toEqual(["Teh", "recieve", "alot"]);
  });
  it("handles suggestions that start after emoji in the original text", () => {
    const t = "😀 teh 😀 recieve";
    const list = [sug(t, "teh"), sug(t, "recieve")];
    const after = "😀😀 teh 😀 recieve";
    expect(edit(t, after, list).map((s) => after.slice(s.start, s.end))).toEqual(["teh", "recieve"]);
  });
  it("is a no-op filter for suggestions that no longer match (defensive)", () => {
    const stale = { id: "x", start: 0, end: 3, original: "Cat" };
    expect(shiftSuggestions([stale], { start: 10, oldEnd: 10, newEnd: 11 }, "Teh cat will x")).toEqual([]);
  });
});

describe("validSuggestions", () => {
  it("keeps only in-range suggestions whose original matches", () => {
    const text = "Teh cat";
    const list: S[] = [
      { id: "a", start: 0, end: 3, original: "Teh" },
      { id: "b", start: 4, end: 7, original: "dog" },
      { id: "c", start: 5, end: 20, original: "at" },
      { id: "d", start: -1, end: 2, original: "Te" },
      { id: "e", start: 3, end: 2, original: "" },
      { id: "f", start: 3, end: 3, original: "" },
    ];
    expect(validSuggestions(list, text).map((s) => s.id)).toEqual(["a", "f"]);
  });
});
