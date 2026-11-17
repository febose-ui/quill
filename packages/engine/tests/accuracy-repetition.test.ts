import { describe, expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.js";
import { runDocumentContextRules } from "../src/rules/document-context.js";

const originals = (text: string, goals?: Parameters<typeof runStyleRules>[0]["goals"]) =>
  runStyleRules({ text, goals }).map((s) => s.original);

describe("accuracy: precision — no false alarms on clean prose", () => {
  it("does not flag ordinary content words repeated nearby (models, reading, green, super)", () => {
    // The old repetition detector flagged ANY repeated >=6-letter word within
    // 110 chars. These are all normal prose and must be left alone.
    const cases = [
      "The models team shipped models for the new models API.",
      "Reading old code is like reading someone else's diary.",
      "Deploy is green, tests are green, everything is green. Ship it.",
      "Super happy that the Super Bowl ads were super good this year.",
    ];
    for (const text of cases) {
      const repeated = runStyleRules({ text }).filter(
        (s) => s.title === "Repeated word" || s.title === "Repetitive sentence start",
      );
      expect(repeated, text).toEqual([]);
      expect(runDocumentContextRules({ text }), text).toEqual([]);
    }
  });

  it("still flags repeated emphatic filler ('literally ... literally')", () => {
    const text = "I literally can't believe it. It literally changed my whole morning.";
    expect(originals(text)).toContain("literally");
  });

  it("does not flag already-capitalised day names", () => {
    for (const text of [
      "Please join on Friday and again on Monday.",
      "The code freeze is next Wednesday.",
      "I look forward to our meeting this Friday.",
    ]) {
      expect(originals(text).some((o) => /friday|monday|wednesday/i.test(o)), text).toBe(false);
    }
  });

  it("flags a genuinely lowercase day name", () => {
    expect(originals("We deploy on friday afternoon.")).toContain("on friday");
  });

  it("does not flag sentence-cased or proper-phrase mixed case as a name inconsistency", () => {
    // "Reading" at a sentence start, "Super Bowl" as a proper phrase.
    for (const text of [
      "Reading the report changed how I read the data.",
      "Super happy that the Super Bowl ads were super good this year.",
    ]) {
      expect(runDocumentContextRules({ text }), text).toEqual([]);
    }
    // A genuine inconsistent product name is still caught.
    const bad = "We use GitHub for issues. The github repository is public.";
    expect(runDocumentContextRules({ text: bad }).some((s) => s.original === "github")).toBe(true);
  });
});

describe("accuracy: recall — deterministic coverage of real mistakes", () => {
  const typoCases: Array<[string, string]> = [
    ["Please recieve the contract.", "recieve"],
    ["We need to seperate the invoices.", "seperate"],
    ["Builds fail untill the fix lands.", "untill"],
    ["The payment was transfered today.", "transfered"],
    ["Thier release fixed the bug.", "Thier"],
    ["The enviroment was kept cold.", "enviroment"],
    ["That output looks wierd.", "wierd"],
    ["Respond befor end of day.", "befor"],
    ["I have a strong intrest in ML.", "intrest"],
    ["Thank you for your convience.", "convience"],
    ["I recieved the package.", "recieved"],
    ["The principle reason is cost.", "principle"],
  ];
  for (const [text, target] of typoCases) {
    it(`catches '${target}'`, () => {
      // The eval harness scores by span overlap, so a rule whose tight span
      // includes the target word (e.g. "principle reason") still counts.
      expect(originals(text).some((o) => o.includes(target))).toBe(true);
    });
  }

  it("catches subject-verb, pronoun and comma-splice mistakes", () => {
    expect(originals("Between you and I, the results are weak.")).toContain("Between you and I");
    expect(originals("Each of the reviewers have signed off.")).toContain("Each of the reviewers have");
    expect(originals("Neither the logs nor the metrics shows a fault.")).toContain("Neither the logs nor the metrics shows");
    expect(originals("The policy changed, however, the rollout continued.")).toContain("changed, however,");
    expect(originals("I sent the invite to both Priya and she.")).toContain("both Priya and she");
    expect(originals("I have lead the team for years.")).toContain("have lead");
  });

  it("catches word-choice and delivery mistakes", () => {
    expect(originals("The reason this works is because caching is cheap.")).toContain("The reason this works is because");
    expect(originals("brand new innovative game-changing revolutionary notes app")).toContain("brand new innovative game-changing revolutionary");
    expect(originals("Why haven't you fixed this bug yet?")).toContain("Why haven't you fixed this bug yet?");
    expect(originals("I made a new framework for testing.")).toContain("made a new framework");
    expect(originals("I have extensive experience in this field.")).toContain("extensive experience");
  });
});
