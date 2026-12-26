import { describe, expect, it } from "vitest";
import { runStyleRules } from "../src/rules/style-rules.js";

const correctness = (text: string) =>
  runStyleRules({ text }).filter((s) => s.category === "correctness");
const fixed = (text: string) => {
  const [hit] = correctness(text);
  return hit ? text.slice(0, hit.start) + hit.replacements[0] + text.slice(hit.end) : text;
};

describe("connectives inside a single clause", () => {
  it.each([
    "First, however, she waited for a few minutes.",
    "One should, however, know what a trie is.",
    "Strictly speaking, however, this is not true.",
    "At night, however, the streets are quiet.",
    "The downside of this approach, however, is the cost.",
    "In smaller towns, however, the bus runs twice a day.",
    "This method, however, allows any input.",
    "When searching, however, one does not need the index.",
    "He looked at the door and, therefore to be safe, locked it.",
  ])("leaves %s", (text) => expect(correctness(text)).toEqual([]));

  it.each([
    ["The bus was late, however, we arrived on time.", "The bus was late; however, we arrived on time."],
    ["She studied every evening, however, the exam was hard.", "She studied every evening; however, the exam was hard."],
    ["Prices rose sharply, consequently, many shops closed.", "Prices rose sharply; consequently, many shops closed."],
    ["The path was flooded, therefore they turned back.", "The path was flooded; therefore, they turned back."],
  ])("fixes %s", (wrong, right) => expect(fixed(wrong)).toBe(right));
});

describe("lowercase after a full stop", () => {
  it.each([
    "This section covers the terms. a. Share means to give. b. You means the reader.",
    "The notice has three parts; ii. a copyright line.",
    "Then draw the page. render() returns nothing.",
    "Check the type first. isNative: whether the call is built in.",
    "Load it at the top. const tool = load(path)",
  ])("leaves %s", (text) => expect(correctness(text)).toEqual([]));

  it("offers a comma for a full stop", () =>
    expect(fixed("We waited for an hour. because the train was late.")).toBe(
      "We waited for an hour, because the train was late.",
    ));

  it("offers a capital after a question", () =>
    expect(fixed("Did you see it? it was huge.")).toBe("Did you see it? It was huge."));
});

it("knows the old word wont", () => {
  expect(correctness("He rose early, as was his wont.")).toEqual([]);
  expect(correctness("She was wont to laugh at this.")).toEqual([]);
  expect(fixed("I wont be there.")).toBe("I won't be there.");
});
