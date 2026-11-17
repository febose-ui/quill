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
