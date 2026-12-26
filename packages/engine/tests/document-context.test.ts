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

  it.each([
    "We started the garden in 2015 and opened it a year later. My father built the shed and made the benches. The garden is now home to forty kinds of rose.",
    "We found the cause on Monday. The cache was full. We changed the limit and deployed the fix. The new limit is 4 GB.",
    "She went home and found the box. He took it to a man who mends clocks and makes keys. It was old, and it had a dent.",
  ])("allows a fact that is still true in a past-tense paragraph: %s", (text) => {
    expect(findTenseShifts(text, none)).toEqual([]);
  });

  it("flags a present-tense verb that continues past actions", () => {
    const text = "She went into the shop and took a basket. She found the milk, then goes to the till. The man was asleep.";
    expect(findTenseShifts(text, none).map((s) => s.original)).toEqual(["goes"]);
  });

  it("does not ask a text to avoid its own subject or a name", () => {
    const filler = "We read it carefully last night, and it looks good to all of us, though two small points still need an answer before we can go ahead and sign.";
    expect(findCrossParagraphRepetition(["The contract came.", "Either side can end the contract.", "I will sign the contract."].join(` ${filler}\n\n`), none)).toEqual([]);
    expect(findCrossParagraphRepetition("I met Jackson.\n\nThen Jackson left.\n\nWe miss Jackson.", none)).toEqual([]);
  });

  it("does not touch single clean paragraphs or the 44 clean controls", () => {
    expect(runDocumentContextRules({ text: "A short and perfectly fine sentence." })).toEqual([]);
    for (const item of CLEAN_NEGATIVE_CONTROLS) {
      expect(runDocumentContextRules({ text: item.text })).toEqual([]);
    }
  });
});
