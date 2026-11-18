import { describe, expect, it } from "vitest";
import { matchSnippetTrigger } from "../../src/content/snippets/expansion";

const MAP = new Map<string, string>([
  ["thanks", "Thank you so much!"],
  ["addr", "12 Quill Lane, Mockville"],
]);

describe("matchSnippetTrigger", () => {
  it("matches a just-typed ;shortcut followed by a space, span excludes the boundary", () => {
    expect(matchSnippetTrigger("Hi there ;thanks ", MAP)).toEqual({
      start: 9,
      end: 16,
      text: "Thank you so much!",
      shortcut: "thanks",
    });
  });

  it("matches at the very start of the field", () => {
    expect(matchSnippetTrigger(";thanks ", MAP)).toEqual({ start: 0, end: 7, text: "Thank you so much!", shortcut: "thanks" });
  });

  it("matches the : sigil and is case-insensitive about the shortcut", () => {
    const hit = matchSnippetTrigger("note :THANKS\n", MAP);
    expect(hit?.shortcut).toBe("thanks");
    expect(hit?.start).toBe(5);
  });

  it("waits for the boundary: no expansion before the space is typed", () => {
    expect(matchSnippetTrigger("Hi ;thanks", MAP)).toBeNull();
  });

  it("returns null for an unknown shortcut", () => {
    expect(matchSnippetTrigger("Hi ;nope ", MAP)).toBeNull();
  });

  it("never triggers on a sigil in the middle of a word (emails, URLs, a;b)", () => {
    expect(matchSnippetTrigger("user;thanks ", MAP)).toBeNull();
    expect(matchSnippetTrigger("see https://x;thanks ", MAP)).toBeNull();
    expect(matchSnippetTrigger("a:addr ", MAP)).toBeNull();
  });

  it("allows a punctuation lead before the sigil", () => {
    expect(matchSnippetTrigger("(;thanks ", MAP)?.start).toBe(1);
    expect(matchSnippetTrigger("— ;thanks ", MAP)?.start).toBe(2);
    expect(matchSnippetTrigger('";thanks ', MAP)?.start).toBe(1);
  });

  it("only matches the token ending exactly at the caret", () => {
    // The boundary was typed somewhere earlier, not just now at the caret.
    expect(matchSnippetTrigger("Hi ;thanks there ", MAP)).toBeNull();
  });
});
