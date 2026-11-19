import { describe, expect, it } from "vitest";
import { CLEAN_NEGATIVE_CONTROLS } from "../evals/dataset.js";
import { computeOverallScore, mergeAndRankSuggestions } from "../src/engine/merge.js";
import { runStyleRules } from "../src/rules/style-rules.js";

describe("Grammarly-grade style rules & calibrated scoring", () => {
  it("flags wordiness, weak verbs, hedging, and repetitions with exact UTF-16 offsets and explanations", () => {
    const text =
      "Hi 🚀 team, in order to finish on time, I just maybe wanted to say we did a review of the plan and it was literally very good and literally fast.";
    const sugs = runStyleRules({ text });

    const byOrig = new Map(sugs.map((s) => [s.original, s]));
    expect(byOrig.get("in order to")?.category).toBe("clarity");
    expect(byOrig.get("in order to")?.replacements).toContain("to");
    expect(byOrig.get("just maybe")?.category).toBe("delivery");
    expect(byOrig.get("did a review of")?.category).toBe("engagement");
    expect(byOrig.get("did a review of")?.replacements).toContain("reviewed");
    expect(byOrig.get("very good")?.category).toBe("engagement");
    expect(byOrig.get("very good")?.replacements.length).toBeGreaterThanOrEqual(2);
    expect(byOrig.get("literally")?.category).toBe("engagement");

    for (const s of sugs) {
      expect(text.slice(s.start, s.end)).toBe(s.original);
      expect(s.explanation?.length).toBeGreaterThan(10);
    }
  });

  it("ignores code spans, URLs, quoted speech, and personal dictionary entries", () => {
    const text =
      'Please check `in order to` and https://example.com/in-order-to and "very good" before we utilize this.';
    const sugs = runStyleRules({ text, dictionary: ["utilize"] });
    expect(sugs).toHaveLength(0);
  });

  it("applies goals-aware delivery rules for formal vs informal writing", () => {
    const text = "Yo guys, we need to ship this ASAP.";
    const formalSugs = runStyleRules({
      text,
      goals: {
        audience: "knowledgeable",
        formality: "formal",
        domain: "email",
        intent: "inform",
      },
    });
    expect(formalSugs.some((s) => s.original === "Yo guys" && s.category === "delivery")).toBe(
      true,
    );

    const informalSugs = runStyleRules({
      text,
      goals: {
        audience: "general",
        formality: "informal",
        domain: "casual",
        intent: "inform",
      },
    });
    expect(informalSugs.some((s) => s.original === "Yo guys")).toBe(false);
  });

  it("computes smooth Grammarly-calibrated 0-100 scores and merges replacements", () => {
    const cleanScore = computeOverallScore([], 50);
    expect(cleanScore).toBeGreaterThanOrEqual(98);

    const shortWithTwoMinor = computeOverallScore(
      [
        {
          id: "1",
          start: 0,
          end: 3,
          original: "teh",
          replacements: ["the"],
          category: "correctness",
          title: "Spelling",
          message: "Typo",
          source: "rules",
        },
        {
          id: "2",
          start: 10,
          end: 21,
          original: "in order to",
          replacements: ["to"],
          category: "clarity",
          title: "Wordy",
          message: "Wordy",
          source: "rules",
        },
      ],
      15,
    );
    expect(shortWithTwoMinor).toBeGreaterThanOrEqual(75);
    expect(shortWithTwoMinor).toBeLessThanOrEqual(90);

    const merged = mergeAndRankSuggestions(
      [
        {
          id: "r1",
          start: 0,
          end: 7,
          original: "utilize",
          replacements: ["use"],
          category: "clarity",
          title: "Word choice",
          message: "Use simpler word.",
          explanation: "Rule explanation.",
          source: "rules",
        },
      ],
      [
        {
          id: "a1",
          start: 0,
          end: 7,
          original: "utilize",
          replacements: ["apply", "adopt"],
          category: "clarity",
          title: "Simpler verb",
          message: "Try apply or adopt.",
          source: "ai",
        },
      ],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].replacements).toEqual(["apply", "adopt", "use"]);
    expect(merged[0].explanation).toBe("Rule explanation.");
  });

  it("deterministically catches the classic misspellings anywhere they sit — including Capitalized at a sentence start (the LT layer leaves capitalized tokens to names)", () => {
    for (const [text, original, replacement] of [
      ["Teh report arrived on time.", "Teh", "The"],
      ["We recieve teh package weekly.", "teh", "the"],
      ["Recieve the package today.", "Recieve", "Receive"],
      ["Thier report arrived on time.", "Thier", "Their"],
      ["Goverment response was slow.", "Goverment", "Government"],
      ["Dont start without me.", "Dont", "Don't"],
      ["Im going to the store.", "Im", "I'm"],
      ["Theyre going to win.", "Theyre", "They're"],
      ["we wont be late", "wont", "won't"],
    ] as const) {
      const hit = runStyleRules({ text }).find((s) => s.original === original);
      expect(hit, `${text} -> ${original}`).toBeDefined();
      expect(hit!.replacements).toContain(replacement);
      expect(text.slice(hit!.start, hit!.end)).toBe(original);
    }
  });

  it("owns the its/it's class deterministically: unambiguous contexts flagged, possessive left alone", () => {
    for (const [text, original, replacement] of [
      ["Its a beautiful day today.", "Its a", "It's a"],
      ["Its not fair to blame the team.", "Its not", "It's not"],
      ["Its the best option we have.", "Its the", "It's the"],
      ["Its been a long week for everyone.", "Its been", "It's been"],
      ["Its time to go home.", "Its time to", "It's time to"],
    ] as const) {
      const hit = runStyleRules({ text }).find((s) => s.original === original);
      expect(hit, `${text} -> ${original}`).toBeDefined();
      expect(hit!.replacements[0]).toBe(replacement);
    }
    // Possessive its before a noun is correct and stays silent.
    expect(runStyleRules({ text: "Its legs were surprisingly strong for such a small creature." })).toEqual([]);
  });

  it("leaves all 44 already-correct casual/slang/code/non-native texts alone (no false alarms)", () => {
    expect(CLEAN_NEGATIVE_CONTROLS.length).toBeGreaterThanOrEqual(40);
    const offenders: string[] = [];
    for (const item of CLEAN_NEGATIVE_CONTROLS) {
      const found = runStyleRules({
        text: item.text,
        goals: item.goals,
        dictionary: [],
      });
      if (found.length) offenders.push(`${item.id}: ${found.map((s) => s.original).join(", ")}`);
    }
    expect(offenders).toEqual([]);
  });

  it("produces 1-click active-voice rewrites, detects monotonous sentence starts, and softens blunt demands", () => {
    const passive = "The vendor contract was signed by our legal team yesterday.";
    const pSugs = runStyleRules({ text: passive });
    const passiveHit = pSugs.find((s) => s.title === "Passive voice");
    expect(passiveHit?.replacements[0]).toBe(
      "Our legal team signed the vendor contract",
    );

    const mono = "We built the service. We wrote tests. We deployed it.";
    const mSugs = runStyleRules({ text: mono });
    expect(mSugs.some((s) => s.title === "Repetitive sentence start" && s.original === "We")).toBe(
      true,
    );

    const blunt = "Send me the updated numbers immediately.";
    const bSugs = runStyleRules({ text: blunt });
    expect(bSugs.some((s) => s.category === "delivery" && s.replacements[0].includes("Could you please"))).toBe(
      true,
    );

    const grammar = "Each of the regional managers have submitted alot of data to confirm weather its important.";
    const gSugs = runStyleRules({ text: grammar });
    const originals = gSugs.map((s) => s.original);
    expect(originals).toContain("Each of the regional managers have");
    expect(originals).toContain("alot");
    expect(originals).toContain("confirm weather");
    expect(originals).toContain("its important");
  });
});
