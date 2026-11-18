import { describe, expect, it } from "vitest";
import { buildExplainExtras } from "../src/utils/text.js";

const at = (text: string, needle: string) => {
  const start = text.indexOf(needle);
  if (start < 0) throw new Error(`needle missing: ${needle}`);
  return { start, end: start + needle.length };
};

describe("buildExplainExtras", () => {
  it("gives a one-line why and a before/after example of the containing sentence", () => {
    const text = "I recieve teh letter. It was very good.";
    const span = at(text, "recieve");
    const { why, example } = buildExplainExtras(text, {
      ...span,
      original: "recieve",
      replacements: ["receive"],
      message: "\u201crecieive\u201d looks misspelled.".replace("recieive", "recieve"),
    });
    expect(why).toBe("\u201crecieive\u201d looks misspelled.".replace("recieive", "recieve"));
    expect(example).toBe("I recieve teh letter. → I receive teh letter.");
  });

  it("handles spans that include their trailing space (splice-style rules)", () => {
    const text = "It was chilly, we were unprepared.";
    const span = at(text, "chilly, ");
    const { example } = buildExplainExtras(text, {
      ...span,
      original: "chilly, ",
      replacements: ["chilly; "],
      message: "Separate these clauses.",
    });
    expect(example).toBe("It was chilly, we were unprepared. → It was chilly; we were unprepared.");
  });

  it("adds the missing space when a bare-word replacement meets a following word", () => {
    const text = "The colour of the sky is blue.";
    const span = at(text, "colour");
    const { example } = buildExplainExtras(text, {
      ...span,
      original: "colour",
      replacements: ["color"],
      message: "Use the US spelling.",
    });
    expect(example).toBe("The colour of the sky is blue. → The color of the sky is blue.");
  });

  it("skips the example for advisory suggestions with no replacement", () => {
    const text = "Although the survey was completed.";
    const span = at(text, "Although");
    const out = buildExplainExtras(text, {
      ...span,
      original: "Although",
      replacements: [],
      message: "This looks like a fragment.",
    });
    expect(out.why).toBe("This looks like a fragment.");
    expect(out.example).toBeUndefined();
  });

  it("is safe on stale or invalid offsets", () => {
    const out = buildExplainExtras("Short text.", {
      start: 5,
      end: 99,
      original: "text",
      replacements: ["x"],
      message: "Why",
    });
    expect(out).toEqual({ why: "Why" });
  });

  it("keeps chat lines atomic by treating newlines as sentence ends", () => {
    const text = "First line is fine.\n teh second line has a typo";
    const span = at(text, "teh");
    const { example } = buildExplainExtras(text, {
      ...span,
      original: "teh",
      replacements: ["the"],
      message: "Spelling",
    });
    expect(example).toBe("teh second line has a typo → the second line has a typo");
  });
});
