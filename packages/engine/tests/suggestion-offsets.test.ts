import { expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.js";

const expectExactSpans = (text: string) => {
  for (const s of runStyleRules({ text })) expect(text.slice(s.start, s.end), s.title).toBe(s.original);
};

it("marks a repeated word that first appears after the opening paragraph", () => {
  const text = [
    "We met on Monday.",
    "The proposal was sent early.",
    "Our proposal covers three years.",
    "Every proposal needs a budget.",
  ].join("\n\n");
  const hit = runStyleRules({ text }).find((s) => s.title === "Repeated across paragraphs");
  expect(hit).toMatchObject({ start: text.indexOf("proposal"), original: "proposal" });
  expectExactSpans(text);
});

it("gives exact spans for every rule on jumbled text", () => {
  const words =
    "the teh cat recieve She dont are is happy. \n\n It was late, he went home. 👩‍🎓 日本語 alot of \"quoted text\" References\n a apple literally literally your the best. Me and him went".split(" ");
  let seed = 7;
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 300; i++) {
    expectExactSpans(Array.from({ length: 90 }, () => words[next(words.length)]).join(" "));
  }
});
