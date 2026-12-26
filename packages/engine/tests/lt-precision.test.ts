import { expect, it } from "vitest";
import { rankCorrections, rankSpellings, shouldIgnoreLanguageToolMatch } from "../src/rules/languagetool.js";
import { LT_PRECISION_CONTROLS } from "../evals/tuning/lt-precision.js";
for (const item of LT_PRECISION_CONTROLS)
  it(`preserves ${item.text}`, () => {
    expect(
      shouldIgnoreLanguageToolMatch(item.text, {
        offset: item.text.indexOf(item.original),
        length: item.original.length,
        message: item.message,
        rule: { issueType: item.issueType, ...(item.category ? { category: { id: item.category } } : {}) },
        replacements: item.replacement ? [{ value: item.replacement }] : [],
      }),
    ).toBe(true);
  });
it("keeps real typos outside code even beside a protected identifier", () => {
  const text = "We use `cacheFoo` to recieve updates.";
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("recieve"),
      length: 7,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(false);
});
it("keeps required punctuation corrections", () => {
  expect(
    shouldIgnoreLanguageToolMatch("We left however it rained.", {
      offset: 8,
      length: 7,
      message: "Add clause-boundary punctuation.",
      rule: { issueType: "typographical" },
    }),
  ).toBe(false);
});

for (const [text, token] of [
  ["Example:\n```ts\ncacheFoo()\n```", "cacheFoo"],
  ["Read https://example.test/cacheFoo before starting.", "cacheFoo"],
])
  it(`protects ${token} in ${text}`, () => {
    expect(
      shouldIgnoreLanguageToolMatch(text, {
        offset: text.indexOf(token),
        length: token.length,
        message: "Possible spelling mistake found.",
        rule: { issueType: "misspelling" },
      }),
    ).toBe(true);
  });

it("ignores a capitalized mid-sentence name whose suggestions are guesses", () => {
  const text = "I support Benfica in the league this year.";
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("Benfica"),
      length: 7,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling", category: { id: "TYPOS" } },
      replacements: [{ value: "Benefice" }],
    }),
  ).toBe(true);
});

it("ignores Hunspell name-guessing (TYPOS) on Capitalized and ALL-CAPS tokens everywhere; known-typo recall is deterministic", () => {
  for (const [text, token] of [
    ["I support Benfica in the league.", "Benfica"],
    ["Benfica won the league this year.", "Benfica"],
    ["WE SUPPORT BENFICA AND THE TEAM.", "BENFICA"],
    ["We won. Benfica celebrated the title.", "Benfica"],
    // Even a near-fix suggestion does not change the name-first reading;
    // the deterministic rules own the known typos (see style-rules tests).
    ["Teh report arrived on time.", "Teh"],
    ["Recieve the package today.", "Recieve"],
    ["TAHT WAS A GREAT GAME.", "TAHT"],
  ] as const) {
    expect(
      shouldIgnoreLanguageToolMatch(text, {
        offset: text.indexOf(token),
        length: token.length,
        message: "Possible spelling mistake found.",
        rule: { issueType: "misspelling", category: { id: "TYPOS" } },
        replacements: [{ value: "Benefice" }, { value: "The" }],
      }),
      token,
    ).toBe(true);
  }
});

it("keeps confused-word flags on Capitalized words — grammar, not name-guessing", () => {
  const text = "Your going to love the new design.";
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: 0,
      length: 4,
      message: "Did you mean \"you're\"?",
      rule: { issueType: "misspelling", category: { id: "CONFUSED_WORDS" }, id: "YOUR" },
      replacements: [{ value: "You're" }],
    }),
  ).toBe(false);
});

it("keeps case-only suggestions (microsoft -> Microsoft) while ignoring accent-only ones", () => {
  // Capitalization suggestions are real catches.
  expect(
    shouldIgnoreLanguageToolMatch("She works for microsoft in Seattle.", {
      offset: 14,
      length: 9,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling", category: { id: "TYPOS" } },
      replacements: [{ value: "Microsoft" }],
    }),
  ).toBe(false);
  expect(
    shouldIgnoreLanguageToolMatch("hey, are you coming?", {
      offset: 0,
      length: 3,
      message: "This sentence does not start with an uppercase letter.",
      rule: { issueType: "typographical", category: { id: "CASING" } },
      replacements: [{ value: "Hey" }],
    }),
  ).toBe(false);
});

it("still flags lowercase misspellings and mixed-case tokens are not names-only", () => {
  // Lowercase typos keep their LT flags.
  expect(
    shouldIgnoreLanguageToolMatch("We recieve teh package weekly.", {
      offset: 3,
      length: 7,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
      replacements: [{ value: "receive" }],
    }),
  ).toBe(false);
  // Mixed-case (McDonalds-style) tokens are not name-shaped by this guard.
  expect(
    shouldIgnoreLanguageToolMatch("We deploy the cacheFoo service.", {
      offset: 14,
      length: 8,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(false);
});

it("ignores accent-only suggestions and keeps real fixes beside them", () => {
  for (const [text, token, replacement, issueType] of [
    ["We met at the cafe today.", "cafe", "café", "typographical"],
    ["The entree menu looked good.", "entree", "entrée", "misspelling"],
    ["Her resume was impressive.", "resume", "résumé", "misspelling"],
  ] as const) {
    expect(
      shouldIgnoreLanguageToolMatch(text, {
        offset: text.indexOf(token),
        length: token.length,
        message: "Possible spelling mistake found.",
        rule: { issueType },
        replacements: [{ value: replacement }],
      }),
      token,
    ).toBe(true);
  }
  // A suggestion that also changes letters is a real correction.
  expect(
    shouldIgnoreLanguageToolMatch("I want a cafee latte.", {
      offset: 9,
      length: 5,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
      replacements: [{ value: "café" }],
    }),
  ).toBe(false);
});

it("ignores suggestions that only append a parenthetical annotation", () => {
  const text = "The ticket costs 5 pounds at the door.";
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("5 pounds"),
      length: 8,
      message: "Consider converting the unit.",
      rule: { issueType: "style" },
      replacements: [{ value: "5 pounds (2.27 kg)" }, { value: "5 pounds (2.27 kilogram)" }],
    }),
  ).toBe(true);
  // A suggestion that actually changes the text is a real correction.
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("5 pounds"),
      length: 8,
      message: "Add a currency symbol.",
      rule: { issueType: "typographical" },
      replacements: [{ value: "5 pounds (GBP)" }, { value: "£5" }],
    }),
  ).toBe(false);
});

it("ignores wanna and kinda like gonna when flagged as informal", () => {
  for (const word of ["gonna", "wanna", "kinda"]) {
    expect(
      shouldIgnoreLanguageToolMatch(`I ${word} go home.`, {
        offset: 2,
        length: word.length,
        message: `The word ${word} is informal.`,
        rule: { issueType: "style" },
      }),
      word,
    ).toBe(true);
  }
});

it("ignores a Capitalized name after a sentence end even with no suggestions at all", () => {
  const text = "We won. Benfica celebrated.";
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("Benfica"),
      length: 7,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling", category: { id: "TYPOS" } },
    }),
  ).toBe(true);
});

it("protects quoted names mid-sentence and lowercase typos beside them", () => {
  const quoted = 'He said "Benfica will win" confidently.';
  expect(
    shouldIgnoreLanguageToolMatch(quoted, {
      offset: quoted.indexOf("Benfica"),
      length: 7,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(true);
  const beside = "Benfica recieve the trophy.";
  expect(
    shouldIgnoreLanguageToolMatch(beside, {
      offset: beside.indexOf("recieve"),
      length: 7,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(false);
});

it("the shape guard is for misspellings only and leaves multi-word spans alone", () => {
  // A multi-word misspelling span is not a name shape and keeps its flag.
  const multi = "We recieved teh order form.";
  expect(
    shouldIgnoreLanguageToolMatch(multi, {
      offset: multi.indexOf("recieved teh"),
      length: 12,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(false);
  // Non-misspelling issue types on capitalized words are unaffected.
  const grammar = "Benfica are playing good today.";
  expect(
    shouldIgnoreLanguageToolMatch(grammar, {
      offset: grammar.indexOf("good"),
      length: 4,
      message: "Use the adverb 'well' after a verb.",
      rule: { issueType: "grammar" },
    }),
  ).toBe(false);
});

for (const [text, token] of [
  ["He sent da report on Friday.", "da"],
  ["THe results came in late.", "THe"],
  ["A resumé of the desicion follows.", "desicion"],
])
  it(`still reports ${token} in ${text}`, () => {
    expect(
      shouldIgnoreLanguageToolMatch(text, {
        offset: text.indexOf(token),
        length: token.length,
        message: "Possible spelling mistake found.",
        rule: { issueType: "misspelling", category: { id: "TYPOS" } },
      }),
    ).toBe(false);
  });

it.each([
  ["realy", ["real", "ready", "really"], "really"],
  ["shoping", ["hoping", "shopping"], "shopping"],
  ["centr", ["CENTR", "centre"], "centre"],
  ["teh", ["the", "tech"], "the"],
  ["Wich", ["With", "Which", "Rich"], "Which"],
  ["wendsday", ["wends day"], "Wednesday"],
  ["alot", ["allot", "a lot"], "a lot"],
])("puts the likeliest spelling of %s first", (typo, candidates, best) => {
  expect(rankSpellings(typo, candidates)[0]).toBe(best);
});
it("treats \"the rebrand\" as a noun but still hears a stray verb after a preposition", () => {
  const at = (text: string, original: string) =>
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf(original),
      length: original.length,
      message: "The verb form looks wrong here.",
      rule: { id: "PREPOSITION_VERB", issueType: "grammar", category: { id: "GRAMMAR" } },
    });
  expect(at("There was a delay before the rebrand soon after.", "rebrand")).toBe(true);
  expect(at("We talked about move house.", "move")).toBe(false);
});

it.each([
  ["PERS_PRONOUN_AGREEMENT", "They ", "was", ["are", "were"], "were"],
  ["PERS_PRONOUN_AGREEMENT", "They ", "is", ["are", "were"], "are"],
  ["HE_VERB_AGR", "Last week she ", "buy", ["buys", "bought"], "bought"],
  ["HE_VERB_AGR", "Every week she ", "buy", ["buys", "bought"], "buys"],
  ["OBJECTIVE_CASE", "She gave it ", "to he", ["to me", "to her", "to him"], "to him"],
  ["PRP_PAST_PART", "", "I done", ["I'm done", "I have done"], "I have done"],
  ["TWO_CONNECTED_MODAL_VERBS", "I ", "will can", ["will, can", "will", "can"], "will"],
  ["THE_WHETHER", "", "The whether", ["Whether", "The weather"], "The weather"],
  ["THIS_NNS", "", "Those car", ["This car", "Those cars"], "That car"],
])("%s after %j offers for %j the form that keeps the meaning", (rule, before, original, candidates, expected) => {
  expect(rankCorrections(rule, before, original, candidates)[0]).toBe(expected);
});

it("does not add a second ending when Do is already being corrected", () => {
  const verb = (text: string) =>
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("like"),
      length: 4,
      message: "The pronoun is usually used with a third-person verb.",
      rule: { id: "HE_VERB_AGR", issueType: "grammar", category: { id: "GRAMMAR" } },
    });
  expect(verb("Do he like tea?")).toBe(true);
  expect(verb("She says he like tea.")).toBe(false);
});

it.each([
  ["I no the answer.", "I no", "I_NO_GOOD", true],
  ["I no good at this.", "I no", "I_NO_GOOD", false],
  ["Most of people agree.", "Most of people", "MOST_SOME_OF_NNS", true],
  ["Most of cars are old.", "Most of cars", "MOST_SOME_OF_NNS", false],
])("in %j the usage rules own %j: %s %s", (text, original, id, expected) => {
  const match = { offset: 0, length: original.length, message: "", rule: { id, issueType: "grammar" } };
  expect(shouldIgnoreLanguageToolMatch(text, match)).toBe(expected);
});

it("leaves \"is depend on\" to the rule that offers \"depends\"", () => {
  expect(
    shouldIgnoreLanguageToolMatch("It is depend on you.", {
      offset: 6,
      length: 6,
      message: "Possible agreement error.",
      rule: { id: "BEEN_PART_AGREEMENT", issueType: "grammar", category: { id: "GRAMMAR" } },
      replacements: [{ value: "depended" }],
    }),
  ).toBe(true);
});

it("treats an amount of money as one thing, but not a group of people", () => {
  const ignored = (text: string) =>
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("is"),
      length: 2,
      message: "The verb form 'is' does not seem to match the subject.",
      rule: { id: "AGREEMENT_SENT_START_2", issueType: "grammar", category: { id: "GRAMMAR" } },
    });
  expect(ignored("Ten pounds is too much.")).toBe(true);
  expect(ignored("Ten dogs is barking.")).toBe(false);
});

it("hyphenates year on year only before a noun", () => {
  const ignored = (text: string) =>
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("year on year"),
      length: 12,
      message: "This word is normally spelled with a hyphen.",
      rule: { id: "EN_COMPOUNDS_YEAR_ON_YEAR", issueType: "misspelling", category: { id: "MISC" } },
      replacements: [{ value: "year-on-year" }],
    });
  expect(ignored("Revenue rose 12% year on year to 4.2m.")).toBe(true);
  expect(ignored("Sales fell year on year.")).toBe(true);
  expect(ignored("We saw year on year growth.")).toBe(false);
});

it.each([
  ["I no him well.", "I", "I_IF"],
  ["He lead the team last year.", "lead", "HE_VERB_AGR"],
  ["My car needs break fluid.", "needs break", "NEED_TO_VB"],
])("leaves %s to the rule with the right fix", (text, original, id) => {
  const match = { offset: text.indexOf(original), length: original.length, message: "Grammar", rule: { id, issueType: "grammar" } };
  expect(shouldIgnoreLanguageToolMatch(text, match)).toBe(true);
});
it("still corrects lead in the present tense", () => {
  expect(shouldIgnoreLanguageToolMatch("He lead the team.", { offset: 3, length: 4, message: "Grammar", rule: { id: "HE_VERB_AGR", issueType: "grammar" } })).toBe(false);
});

it("never leads with a spelling fix that only moves the space", () => {
  expect(rankCorrections("MORFOLOGIK_RULE_EN_US", "My ", "mums car", ["mum scar", "mum's car"])).toEqual(["mum's car", "mum scar"]);
});
