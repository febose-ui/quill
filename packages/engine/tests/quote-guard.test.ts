import { describe, expect, it } from "vitest";
import { shouldIgnoreLanguageToolMatch } from "../src/rules/languagetool.js";
import { runStyleRules } from "../src/rules/style-rules.js";
import {
  filterProtectedAiSuggestions,
  filterSuggestionsInProtectedSpans,
} from "../src/ai/analyzer.js";

/**
 * Citation and quote guard, integration level: quoted material and
 * reference lists must never be "corrected" by any layer — local rules,
 * LanguageTool's shared policy, or the AI path.
 */
describe("citation and quote guard", () => {
  const QUOTED = 'She wrote "I definately wont forget this" in her diary.';
  const SINGLE = "He said 'the goverment is slow' and everyone heard it.";
  const CURLY = "The author claims “this is definately wrong” in chapter two.";
  const MENTIONED = 'See "recieve" in chapter three, where the author misspells it.';
  const REFS = [
    "My essay ends here.",
    "",
    "References",
    "Smith, J. (2020). Teh Case for Slower News. Example Press.",
    "",
    "After the list, checking resumes and teh mistakes matter again.",
  ].join("\n");

  it("local rules leave quoted misspellings alone but still flag them outside quotes", () => {
    for (const text of [QUOTED, SINGLE, CURLY, MENTIONED, REFS]) {
      const suggestions = runStyleRules({ text });
      const flagged = suggestions.map((s) => s.original).join("|").toLowerCase();
      expect(flagged, `no quoted mistake is flagged in: ${text.slice(0, 40)}`)
        .not.toMatch(/definately|wont|goverment|recieve|teh case/);
    }
    // The same mistakes outside protected regions are still caught.
    const outside = "She definately wont forget this and the goverment agrees.";
    const suggestions = runStyleRules({ text: outside });
    const flagged = suggestions.map((s) => s.original).join("|").toLowerCase();
    expect(flagged).toContain("definately");
    expect(flagged).toContain("goverment");
  });

  it("the shared LanguageTool policy ignores matches inside quotes and reference lists", () => {
    const inside = QUOTED.indexOf("definately");
    expect(
      shouldIgnoreLanguageToolMatch(QUOTED, { offset: inside, length: "definately".length, message: "Spelling" }),
    ).toBe(true);
    const plain = "She definately wont forget this.";
    expect(
      shouldIgnoreLanguageToolMatch(plain, { offset: "She ".length, length: "definately".length, message: "Spelling" }),
    ).toBe(false);
    const refEntry = REFS.indexOf("Teh Case");
    expect(
      shouldIgnoreLanguageToolMatch(REFS, { offset: refEntry, length: "Teh Case".length, message: "Spelling" }),
    ).toBe(true);
  });

  it("AI suggestions inside protected spans are dropped before they reach the merge", () => {
    const ai = [
      { start: QUOTED.indexOf("definately"), end: QUOTED.indexOf("definately") + 10, original: "definately" },
      { start: QUOTED.indexOf("diary"), end: QUOTED.indexOf("diary") + 5, original: "diary" },
    ];
    const kept = filterProtectedAiSuggestions(ai as never, QUOTED);
    expect(kept.map((s) => s.original)).toEqual(["diary"]);
  });

  it("a reference-list mistake is dropped from every layer", () => {
    const start = REFS.indexOf("Teh Case");
    expect(filterSuggestionsInProtectedSpans(REFS)).toContainEqual(
      expect.objectContaining({ reason: "reference", start: expect.any(Number) }),
    );
    const kept = filterProtectedAiSuggestions(
      [{ start, end: start + 8, original: "Teh Case" }] as never,
      REFS,
    );
    expect(kept).toEqual([]);
  });
});
