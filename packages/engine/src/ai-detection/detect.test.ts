import { describe, expect, it } from "vitest";
import { detectAiWriting, AI_WRITING_DISCLAIMER } from "./index.js";
import type { AiWritingResult } from "./index.js";

const FORMULAIC =
  "Furthermore, it is important to note that the system may operate in a manner that generally tends to produce consistent outcomes. " +
  "Moreover, the framework could potentially suggest that such results might appear in many different contexts. " +
  "Additionally, the process may often require that users consider whether these factors could influence the final outcome. " +
  "However, it should be noted that the overall approach generally seems to suggest a relatively stable pattern. " +
  "Consequently, the methodology may typically require further analysis before definitive conclusions can be reached. " +
  "In conclusion, these findings perhaps suggest that the system could potentially offer meaningful benefits.";

const INFORMAL =
  "I went to the store yesterday and, honestly, it was kinda a mess. " +
  "The line was super long, so I basically just grabbed some milk and headed out. " +
  "Didn't really need much else, but I ended up spending way too much anyway lol.";

const CLEAN_HUMAN_ACADEMIC =
  "I keep coming back to the question of whether the study was ever really about attention at all. " +
  "The researchers framed it as an attention experiment, certainly. But the task rewarded patience more than vigilance, and the participants who scored highest treated it like a meditation exercise. " +
  "That strikes me as a design problem more than a finding. If you set out to measure one thing and your instrument rewards another, the honest conclusion is not that attention spans are shrinking but that your measure was wrong. " +
  "I doubt the authors would agree with this reading, and the peer review record suggests nobody raised it at the time, which is its own small mystery.";

function assertResultShape(result: AiWritingResult): void {
  expect(["low", "medium", "high"]).toContain(result.label);
  expect(Number.isFinite(result.likelihood)).toBe(true);
  expect(result.likelihood).toBeGreaterThanOrEqual(0);
  expect(result.likelihood).toBeLessThanOrEqual(1);
  expect(typeof result.summary).toBe("string");
  expect(typeof result.disclaimer).toBe("string");
  for (const e of result.evidence) {
    expect(typeof e.id).toBe("string");
    expect(typeof e.label).toBe("string");
    expect(typeof e.detail).toBe("string");
    expect(Number.isFinite(e.weight)).toBe(true);
  }
  if (result.sentences !== undefined) {
    expect(Array.isArray(result.sentences)).toBe(true);
    for (const s of result.sentences) {
      expect(Number.isInteger(s.start)).toBe(true);
      expect(Number.isInteger(s.end)).toBe(true);
      expect(s.end).toBeGreaterThan(s.start);
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(1);
      expect(typeof s.note).toBe("string");
    }
  }
  if (result.confidence !== undefined) {
    expect(["low", "medium", "high"]).toContain(result.confidence);
  }
}

describe("detectAiWriting (v2)", () => {
  it("returns low for clean informal text, with negative evidence", () => {
    const result = detectAiWriting(INFORMAL);
    assertResultShape(result);
    expect(result.label).toBe("low");
    expect(result.evidence.some((e) => e.weight < 0)).toBe(true);
  });

  it("labels formulaic text high and names its evidence", () => {
    const result = detectAiWriting(FORMULAIC);
    assertResultShape(result);
    expect(result.label).toBe("high");
    const ids = result.evidence.map((e) => e.id);
    expect(ids).toContain("connector-openers");
    expect(ids).toContain("hedging");
    expect(result.evidence.some((e) => e.weight > 0)).toBe(true);
  });

  it("keeps careful human academic writing below the loud verdict", () => {
    const result = detectAiWriting(CLEAN_HUMAN_ACADEMIC);
    assertResultShape(result);
    // The product promise: real human prose never lands in the "high" band.
    expect(result.label).not.toBe("high");
    expect(result.likelihood).toBeLessThan(0.7);
  });

  it("returns low with likelihood 0 for empty and very short text", () => {
    for (const text of ["", "   ", "Hello world.", "one two three"]) {
      const result = detectAiWriting(text);
      assertResultShape(result);
      expect(result.label).toBe("low");
      expect(result.likelihood).toBe(0);
      expect(result.evidence).toEqual([]);
      expect(result.sentences).toBeUndefined();
    }
  });

  it("flags suspect sentences with valid spans on formulaic text", () => {
    const result = detectAiWriting(FORMULAIC);
    expect(result.sentences).toBeDefined();
    const sentences = result.sentences!;
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences.length).toBeLessThanOrEqual(4);
    // Spans index into the original text and the quote must match.
    for (const s of sentences) {
      expect(FORMULAIC.slice(s.start, s.end).startsWith(s.text.slice(0, 20))).toBe(true);
      expect(s.score).toBeGreaterThanOrEqual(0.45);
    }
    // The most suspect sentence is first.
    const scores = sentences.map((s) => s.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  it("keeps likelihood finite and within [0, 1] across inputs", () => {
    const samples = [
      INFORMAL,
      FORMULAIC,
      "the ".repeat(40),
      "a b c d e f g h i j k l m n o p q r s t ",
      FORMULAIC + FORMULAIC + FORMULAIC,
      "!?.   \n\t",
    ];
    for (const text of samples) {
      const result = detectAiWriting(text);
      assertResultShape(result);
    }
  });

  it("clamps extreme inputs to the bounded range", () => {
    const maxed = detectAiWriting(FORMULAIC.repeat(4));
    assertResultShape(maxed);
    expect(maxed.likelihood).toBeLessThanOrEqual(1);
    expect(maxed.likelihood).toBeGreaterThanOrEqual(0.01);
    const zeroed = detectAiWriting("");
    expect(zeroed.likelihood).toBe(0);
  });

  it("is deterministic for the same text", () => {
    const first = detectAiWriting(FORMULAIC);
    const second = detectAiWriting(FORMULAIC);
    const third = detectAiWriting(FORMULAIC);
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(second.evidence.map((e) => e.id)).toEqual(
      first.evidence.map((e) => e.id),
    );
  });

  it("uses the exact disclaimer and never claims certainty", () => {
    const result = detectAiWriting(FORMULAIC);
    expect(result.disclaimer).toBe(AI_WRITING_DISCLAIMER);
    expect(result.disclaimer).toContain("not proof of AI authorship");
    for (const text of [result.summary, result.disclaimer]) {
      expect(text).not.toMatch(/certainly|definitely|proven|proof positive/i);
    }
  });

  it("does not reference other vendors' model names in its output", () => {
    const serialized = JSON.stringify(detectAiWriting(FORMULAIC));
    expect(serialized).not.toMatch(
      /grok|chatgpt|claude|haiku|llama|gemini|mistral|sonnet|opus/i,
    );
  });

  it("matches label to likelihood thresholds", () => {
    for (const text of [INFORMAL, FORMULAIC, "the ".repeat(40), "", "hi"]) {
      const result = detectAiWriting(text);
      const expected =
        result.likelihood < 0.4
          ? "low"
          : result.likelihood < 0.7
            ? "medium"
            : "high";
      expect(result.label).toBe(expected);
    }
  });

  it("reports confidence that grows with text length", () => {
    const short = detectAiWriting(INFORMAL);
    const long = detectAiWriting(FORMULAIC.repeat(3));
    const rank = { low: 0, medium: 1, high: 2 } as const;
    expect(rank[short.confidence!]).toBeLessThanOrEqual(rank[long.confidence!]);
    expect(long.confidence).not.toBe("low");
  });

  it("includes a percentage in every summary", () => {
    for (const text of [INFORMAL, FORMULAIC, CLEAN_HUMAN_ACADEMIC]) {
      const r = detectAiWriting(text);
      expect(r.summary).toMatch(/AI likelihood \d+%/);
    }
  });
});
