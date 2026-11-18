import { describe, expect, it } from "vitest";
import { buildCheckSystemPrompt } from "../src/ai/analyzer.js";
import { buildGenrePromptSection, inferGenre } from "../src/ai/prompts.js";
import { MODELS_CONFIG } from "../src/config.js";
import type { Goals } from "../src/types.js";

const G = (over: Partial<Goals> = {}): Goals => ({
  audience: "general",
  formality: "neutral",
  domain: "general",
  intent: "inform",
  ...over,
});

describe("genre-aware check prompts", () => {
  it("infers all five genres from goals alone (no contract change)", () => {
    expect(inferGenre(G({ domain: "email", formality: "formal" }))).toBe("email");
    expect(inferGenre(G({ domain: "academic", formality: "formal" }))).toBe("essay");
    expect(inferGenre(G({ domain: "casual", formality: "informal" }))).toBe("tweet");
    expect(inferGenre(G({ domain: "business", formality: "neutral" }))).toBe("slack");
    expect(inferGenre(G({ domain: "business", formality: "formal" }))).toBe("cover_letter");
    expect(inferGenre(G())).toBe("general");
  });

  it("adds concrete per-genre few-shot examples to the system prompt", () => {
    const cases: Array<[Goals, string[]]> = [
      [G({ domain: "email", formality: "formal" }), ["was signed by our legal team", "just maybe"]],
      [G({ domain: "academic", formality: "formal" }), ["very important", "In order to"]],
      [G({ domain: "casual", formality: "informal" }), ["literally", "really great", "you're"]],
      [G({ domain: "business", formality: "neutral" }), ["did a review of", "Due to the fact that"]],
      [G({ domain: "business", formality: "formal" }), ["was responsible for managing", "outside the box"]],
    ];
    for (const [goals, needles] of cases) {
      const prompt = buildCheckSystemPrompt(goals, "en-US");
      for (const n of needles) expect(prompt).toContain(n);
      expect(prompt).toContain("SMALLEST possible");
      expect(prompt).toContain("technical or domain jargon");
    }
  });

  it("tells the fast model to leave casual tweets alone and keep spans tight", () => {
    const tweet = buildGenrePromptSection(G({ domain: "casual", formality: "informal" }));
    expect(tweet).toContain("TWEETS ARE CASUAL");
    expect(tweet).toContain("'your building'");
    expect(tweet).toContain("'literally changed'");
  });

  it("keeps the model routing: Haiku fast, Opus best, Hydrogen think, never Grok", () => {
    expect(MODELS_CONFIG.fast.primary).toBe("claude-haiku-5-5");
    expect(MODELS_CONFIG.fast.fallback).toBe("gemini-3.5-flash-lite");
    expect(MODELS_CONFIG.best.primary).toBe("claude-opus-5-5");
    expect(MODELS_CONFIG.think.primary).toBe("gemini-4-hydrogen-xhigh");
    expect(JSON.stringify(MODELS_CONFIG).toLowerCase()).not.toContain("grok");
  });

  it("tells the model not to flag ordinary repeated words, mixed case or correct casual prose", () => {
    const sys = buildCheckSystemPrompt(G({ domain: "casual", formality: "informal" }), "en-US");
    expect(sys).toContain("false alarm is worse than a missed stylistic tweak");
    expect(sys).toContain("A repeated ordinary noun");
    const tweet = buildGenrePromptSection(G({ domain: "casual", formality: "informal" }));
    expect(tweet).toContain("DO NOT FLAG");
    expect(tweet).toContain("models team shipped models");
    const slack = buildGenrePromptSection(G({ domain: "business", formality: "neutral" }));
    expect(slack).toContain("DO NOT FLAG");
  });

  it("guards bare simple present from invented tense errors (real student bug)", () => {
    // "I receive the letter." was flagged as needing "received" by the fast
    // model with no time evidence in the text. The prompt must forbid that
    // while still allowing real tense errors with in-text past-time markers.
    const sys = buildCheckSystemPrompt(G(), "en-US");
    expect(sys).toContain("Never change a verb's tense without time evidence");
    expect(sys).toContain('"I receive the letter."');
    expect(sys).toContain('"I receive your email."');
    expect(sys).toContain("Yesterday I receive your email.");
    expect(sys).toContain("has wrote three reports");
    // The guard must be genre-independent: it lives in the shared prompt, so
    // default (general) goals get it too.
    expect(buildGenrePromptSection(G())).not.toContain("Never change a verb's tense");
  });
});
