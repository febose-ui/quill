import { describe, expect, it } from "vitest";
import {
  countCharacters, countSentences, countWords, formatReadingTime, groupSuggestions, isSingleWord, previewOf, readabilityLabel, replacementLabel,
} from "../../src/sidepanel/format";
import { outcomeOf, pinnedTabFromSearch } from "../../src/sidepanel/connection";
import { isRestrictedUrl } from "../../src/sidepanel/App";
import { ENGINE_HELP } from "../../src/sidepanel/engineHelp";
import type { Suggestion } from "../../src/shared/contract";

const s = (category: Suggestion["category"], start: number, original = "x", replacements: string[] = ["y"]): Suggestion => ({
  id: `${category}-${start}`, start, end: start + original.length, original, replacements, category, title: "t", message: "m", source: "rules",
});

describe("side panel formatting", () => {
  it("formats reading time as '< 1 min' or m:ss", () => {
    expect(formatReadingTime(0)).toBe("< 1 min");
    expect(formatReadingTime(59)).toBe("< 1 min");
    expect(formatReadingTime(null)).toBe("< 1 min");
    expect(formatReadingTime(60)).toBe("1:00");
    expect(formatReadingTime(125)).toBe("2:05");
    expect(formatReadingTime(754.6)).toBe("12:35");
  });
  it("labels readability with Flesch bands", () => {
    expect(readabilityLabel(95)).toBe("Very easy");
    expect(readabilityLabel(85)).toBe("Easy");
    expect(readabilityLabel(74)).toBe("Fairly easy");
    expect(readabilityLabel(62)).toBe("Plain English");
    expect(readabilityLabel(55)).toBe("Fairly difficult");
    expect(readabilityLabel(40)).toBe("Difficult");
    expect(readabilityLabel(12)).toBe("Very difficult");
  });
  it("counts characters, words and sentences locally", () => {
    expect(countCharacters("héllo 👋")).toBe(7);
    expect(countWords("It's a well-known fact, isn't it?")).toBe(6);
    expect(countSentences("")).toBe(0);
    expect(countSentences("  ...  ")).toBe(0);
    expect(countSentences("One. Two! Three? Four")).toBe(4);
    expect(countSentences("No terminal punctuation")).toBe(1);
  });
  it("groups suggestions by category in canonical order, sorted by position", () => {
    const g = groupSuggestions([s("delivery", 1), s("clarity", 9), s("correctness", 20), s("clarity", 3), s("correctness", 5)]);
    expect(g.map((x) => x.category)).toEqual(["correctness", "clarity", "delivery"]);
    expect(g[0].items.map((x) => x.start)).toEqual([5, 20]);
    expect(g[1].items.map((x) => x.start)).toEqual([3, 9]);
  });
  it("offers 'add to dictionary' only for single-word correctness suggestions", () => {
    expect(isSingleWord(s("correctness", 0, "recieve"))).toBe(true);
    expect(isSingleWord(s("correctness", 0, "don’t"))).toBe(true);
    expect(isSingleWord(s("correctness", 0, "a apple"))).toBe(false);
    expect(isSingleWord(s("correctness", 0, "  "))).toBe(false);
    expect(isSingleWord(s("clarity", 0, "word"))).toBe(false);
  });
  it("previews original → replacement, 'Remove' for empty replacements", () => {
    expect(previewOf(s("correctness", 0, "teh", ["the"]))).toEqual({ from: "teh", to: "the", remove: false });
    expect(previewOf(s("delivery", 0, "I think", [""]))).toEqual({ from: "I think", to: "Remove", remove: true });
    expect(previewOf(s("clarity", 0, "warning only", [])).to).toBeNull();
    expect(previewOf(s("clarity", 0, "a".repeat(40), ["b"])).from).toHaveLength(26);
    expect(replacementLabel(" ")).toBe("Space");
    expect(replacementLabel("")).toBe("Remove");
  });
});

describe("side panel connection helpers", () => {
  it("parses ?tabId=", () => {
    expect(pinnedTabFromSearch("?tabId=42")).toBe(42);
    expect(pinnedTabFromSearch("")).toBeNull();
    expect(pinnedTabFromSearch("?tabId=")).toBeNull();
    expect(pinnedTabFromSearch("?tabId=abc")).toBeNull();
    expect(pinnedTabFromSearch("?tabId=-1")).toBeNull();
  });
  it("normalises command results from the hub and the content script", () => {
    expect(outcomeOf("apply", { type: "commandResult", ok: false, error: "Receiving end does not exist." })).toEqual({ kind: "apply", ok: false, error: "Receiving end does not exist." });
    expect(outcomeOf("apply", { type: "commandResult", ok: false })).toEqual({ kind: "apply", ok: false, error: "The page did not respond." });
    expect(outcomeOf("getSelectionText", { type: "commandResult", ok: true, data: { text: "hi", start: 0, end: 2 } })).toEqual({ kind: "getSelectionText", ok: true, data: { text: "hi", start: 0, end: 2 } });
  });
  it("knows which pages can't run content scripts", () => {
    expect(isRestrictedUrl("chrome://extensions/")).toBe(true);
    expect(isRestrictedUrl("chrome-extension://abc/sidepanel.html")).toBe(true);
    expect(isRestrictedUrl("https://chromewebstore.google.com/detail/x")).toBe(true);
    expect(isRestrictedUrl("https://example.com/")).toBe(false);
    expect(isRestrictedUrl("file:///tmp/a.html")).toBe(false);
    expect(isRestrictedUrl("")).toBe(false);
  });
  it("keeps the engine start command in one constant", () => {
    expect(ENGINE_HELP.command).toMatch(/engine/);
    expect(ENGINE_HELP.readme).toBe("packages/engine/README.md");
  });
});
