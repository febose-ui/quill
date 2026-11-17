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
}

describe("detectAiWriting", () => {
  it("returns low for clean informal text, with negative evidence", () => {
    const result = detectAiWriting(INFORMAL);
    assertResultShape(result);
    expect(result.label).toBe("low");
    expect(result.evidence.some((e) => e.weight < 0)).toBe(true);
  });

  it("labels formulaic text medium/high and names its evidence", () => {
    const result = detectAiWriting(FORMULAIC);
    assertResultShape(result);
    expect(["medium", "high"]).toContain(result.label);
    const ids = result.evidence.map((e) => e.id);
    expect(ids).toContain("formulaic-transitions");
    expect(ids).toContain("hedging");
    expect(result.evidence.some((e) => e.weight > 0)).toBe(true);
  });

  it("returns low with likelihood 0 for empty and very short text", () => {
    for (const text of ["", "   ", "Hello world.", "one two three"]) {
      const result = detectAiWriting(text);
      assertResultShape(result);
      expect(result.label).toBe("low");
      expect(result.likelihood).toBe(0);
      expect(result.evidence).toEqual([]);
    }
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
    expect(maxed.label).toBe("high");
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
    expect(result.disclaimer).toBe(
      "Heuristic only — not proof of AI authorship.",
    );
    for (const text of [result.summary, result.disclaimer]) {
      expect(text).not.toMatch(/certainly|definitely|proven|proof positive/i);
    }
  });

  it("does not reference any model names", () => {
    const serialized = JSON.stringify(detectAiWriting(FORMULAIC));
    expect(serialized).not.toMatch(
      /grok|gpt|claude|haiku|llama|gemini|mistral|sonnet|opus|model/i,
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
});
