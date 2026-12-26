import { describe, expect, it } from "vitest";
import {
  findCrossParagraphRepetition,
  findNameCapitalizationIssues,
  findSpellingVariantIssues,
  findTenseShifts,
  runDocumentContextRules,
} from "../src/rules/document-context.js";
import { CLEAN_NEGATIVE_CONTROLS } from "../evals/dataset.js";

const none = new Set<string>();

describe("whole-document consistency", () => {
  it("keeps one spelling variant across a document", () => {
    const text =
      "The color of the sky is blue. We measured the colour, then rechecked the colour in the lab.";
    const sugs = findSpellingVariantIssues(text, none);
    expect(sugs.map((s) => s.original)).toContain("color");
    expect(sugs[0].replacements[0]).toBe("colour");
  });

  it("keeps a repeated name capitalised the same way", () => {
    const text = "We use GitHub for issues. The github repository is public.";
    const sugs = findNameCapitalizationIssues(text, none);
    expect(sugs.some((s) => s.original === "github")).toBe(true);
    expect(sugs.find((s) => s.original === "github")?.replacements[0]).toBe("GitHub");
  });

  it.each([
    "The United States has 50 states.",
    "The Board met on Friday, and every board member voted.",
    "The Prime Minister met a minister from France.",
    "This is IMPORTANT, and I mean important.",
  ])("leaves a word that is both a title and an ordinary word: %s", (text) => {
    expect(findNameCapitalizationIssues(text, none)).toEqual([]);
  });

  it("catches a content word repeated across three paragraphs", () => {
    const text = [
      "The architecture review covered the gateway service and its caching layer.",
      "Next week we will profile the gateway service under a heavier load.",
      "Finally, document the gateway service rollout for the support team.",
    ].join("\n\n");
    const sugs = findCrossParagraphRepetition(text, none);
    expect(sugs.some((s) => /gateway/i.test(s.original))).toBe(true);
  });

  it("flags a narrow past-to-present tense shift", () => {
    const text =
      "She opened the laptop, reviewed the notes, wrote the summary, shipped the patch, and closes the ticket before lunch.";
    const sugs = findTenseShifts(text, none);
    expect(sugs.some((s) => s.original === "closes")).toBe(true);
  });

  it("does not touch single clean paragraphs or the 44 clean controls", () => {
    expect(runDocumentContextRules({ text: "A short and perfectly fine sentence." })).toEqual([]);
    for (const item of CLEAN_NEGATIVE_CONTROLS) {
      expect(runDocumentContextRules({ text: item.text })).toEqual([]);
    }
  });
});
