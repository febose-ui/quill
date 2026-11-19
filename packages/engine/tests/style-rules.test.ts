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

  it("catches the precision-safe recall classes the AI layer used to miss unstably", () => {
    for (const [text, original, replacement] of [
      // Greeting comma.
      ["Hi Mark thanks for getting back to me.", "Hi Mark", "Hi Mark,"],
      // Historical term capitalization.
      ["The industrial revolution transformed British society.", "industrial revolution", "Industrial Revolution"],
      // Tech-name capitalization.
      ["We use python for all our data scripts.", "use python", "use Python"],
      // Time colon.
      ["The train leaves at 8;30 every morning.", "at 8;30", "at 8:30"],
      // Lie/lay both directions.
      ["He laid down for a nap after lunch.", "laid down for a nap", "lay down for a nap"],
      ["Please lie the documents on my desk.", "lie the", "lay the"],
      // Bored/boring.
      ["The lecture was bored and everyone yawned.", "lecture was bored", "lecture was boring"],
      // Complement/compliment.
      ["I would like to complement the chef on the meal.", "complement the chef", "compliment the chef"],
      // Infer/imply.
      ["The results infer that the treatment worked.", "results infer", "results imply"],
      // Insure/ensure.
      ["We need to insure that the data is backed up.", "insure that", "ensure that"],
      // Capable/compatible.
      ["The new software is capable with older systems.", "capable with", "compatible with"],
      // Indefinite pronoun agreement.
      ["Everyone who applied were invited to interview.", "Everyone who applied were", "Everyone who applied was"],
      // Past-time markers.
      ["Yesterday I go to the museum with my sister.", "Yesterday I go", "Yesterday I went"],
      ["The train will leave at 8:15 yesterday morning.", "will leave", "left"],
      // Plural possessive.
      ["The students books were left in the classroom.", "students books", "students' books"],
      ["We visited my parents house over the weekend.", "parents house", "parents' house"],
      // Wordiness.
      ["The system was completely finished ahead of schedule.", "completely finished", "finished"],
      ["The end result of the experiment was disappointing.", "end result", "result"],
      ["We must continue on with the trial next week.", "continue on with", "continue with"],
      // Confused whether.
      ["I can't decide weather to accept the offer.", "decide weather", "decide whether"],
      // Present-tense capability verb with a past "when" clause.
      ["The old API doesn't support streaming when it was first released.", "doesn't support", "didn't support"],
      // Proper-phrase capitalization.
      ["The study was funded by the national science foundation.", "national science foundation", "National Science Foundation"],
      // Disinterested/uninterested.
      ["I'm completely disinterested in that topic.", "disinterested in", "uninterested in"],
      // Wordiness.
      ["The future plans for the project are ambitious.", "future plans", "plans"],
    ] as const) {
      const hit = runStyleRules({ text }).find((s) => s.original === original);
      expect(hit, `${text} -> ${original}`).toBeDefined();
      expect(hit!.replacements[0], `${text} -> ${original}`).toBe(replacement);
      expect(text.slice(hit!.start, hit!.end)).toBe(original);
    }
  });

  it("flags a sentence boundary followed by a lowercase word, never after abbreviations", () => {
    for (const [text, boundaryAt] of [
      ["It was a cold, rainy day. and we decided to stay inside.", "day."],
      ["I was tired. so I went home early.", "tired."],
      ["Because the weather was bad. we cancelled the picnic.", "bad."],
      ["Despite the heavy rain. the match continued.", "rain."],
      ["Wow! that was close.", "Wow!"],
    ] as const) {
      const hit = runStyleRules({ text }).find((s) => s.title === "Sentence boundary");
      expect(hit, text).toBeDefined();
      expect(hit!.original).toBe(boundaryAt.slice(-1));
      expect(hit!.replacements).toEqual([","]);
      expect(text.slice(hit!.start, hit!.end)).toBe(boundaryAt.slice(-1));
    }
    // Abbreviation periods and decimals never end sentences.
    for (const text of [
      "Compare e.g. the two options before deciding.",
      "We tried vs. the other approach last quarter.",
      "Please bring pens, paper etc. and arrive early.",
      "A. J. Kowalski arrived early.",
      "The value is 3.14 in this configuration.",
      "Dr. smith will see you now.",
    ]) {
      expect(runStyleRules({ text }).find((s) => s.title === "Sentence boundary"), text).toBeUndefined();
    }
  });

  it("leaves the new recall rules silent on their correct counterparts (precision)", () => {
    for (const text of [
      "The wine complements the cheese on the board.",   // complement + on, no person
      "I infer from the data that the trend is real.",    // the reader infers
      "We insure the car against theft.",                 // actual insurance
      "The children were bored by the long film.",        // people are bored
      "I lay the documents on your desk every morning.",  // correct lay
      "He lay down for a nap after lunch.",               // correct lie, past
      "Everyone who applied was invited to interview.",   // correct agreement
      "Yesterday I went to the museum with my sister.",   // correct past
      "The train left at 8:15 yesterday morning.",        // correct past
      "The students' books were left in the classroom.",  // correct possessive
      "The software is compatible with older systems.",   // correct word
      "We use Python for all our data scripts.",          // correct capitalization
      "The train leaves at 8:30 every morning.",          // correct time
      "If I were in their position, I would choose differently.", // subjunctive
      "A disinterested observer reviewed the results.",   // correct disinterested
      // Present tense is right when the when-clause is an indirect question or
      // a mental verb — the tense rule's verb whitelist must not fire.
      "He doesn't remember when they were young.",
      "The changelog doesn't mention when it was released.",
      "The API doesn't state when it was deprecated.",
    ]) {
      expect(runStyleRules({ text }).filter((s) => s.source === "rules"), text).toEqual([]);
    }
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
