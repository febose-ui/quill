import { expect, it } from "vitest";
import { shouldIgnoreLanguageToolMatch } from "../src/rules/languagetool.js";
import { LT_PRECISION_CONTROLS } from "../evals/tuning/lt-precision.js";
for (const item of LT_PRECISION_CONTROLS)
  it(`preserves ${item.text}`, () => {
    expect(
      shouldIgnoreLanguageToolMatch(item.text, {
        offset: item.text.indexOf(item.original),
        length: item.original.length,
        message: item.message,
        rule: { issueType: item.issueType },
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
      rule: { issueType: "misspelling" },
      replacements: [{ value: "Benefice" }],
    }),
  ).toBe(true);
});

it("still flags a capitalized unknown at a sentence start", () => {
  const text = "Teh report arrived on time.";
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("Teh"),
      length: 3,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(false);
});

it("still flags a capitalized unknown right after a sentence end", () => {
  const text = "We won. Benfica celebrated.";
  expect(
    shouldIgnoreLanguageToolMatch(text, {
      offset: text.indexOf("Benfica"),
      length: 7,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(false);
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

it("leaves all-caps and multi-word spans alone (the guard is for names only)", () => {
  const caps = "We use CACHEFOO at work.";
  expect(
    shouldIgnoreLanguageToolMatch(caps, {
      offset: caps.indexOf("CACHEFOO"),
      length: 8,
      message: "Possible spelling mistake found.",
      rule: { issueType: "misspelling" },
    }),
  ).toBe(false);
});
