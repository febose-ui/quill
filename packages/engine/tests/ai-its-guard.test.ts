import { describe, expect, it } from "vitest";
import { isItsItSSuggestion } from "../src/ai/analyzer.js";

describe("isItsItSSuggestion", () => {
  it("recognizes both directions of the its/it's confusion", () => {
    expect(isItsItSSuggestion("Its", ["It's"])).toBe(true);
    expect(isItsItSSuggestion("its", ["it's"])).toBe(true);
    expect(isItsItSSuggestion("it's", ["its"])).toBe(true);
    expect(isItsItSSuggestion("It's", ["Its"])).toBe(true);
  });

  it("recognizes the class even with no replacements", () => {
    expect(isItsItSSuggestion("Its", [])).toBe(true);
    expect(isItsItSSuggestion("it's", [])).toBe(true);
  });

  it("leaves other words and multi-word spans alone", () => {
    expect(isItsItSSuggestion("Its legs were", ["It's legs were"])).toBe(false);
    expect(isItsItSSuggestion("itself", ["it's self"])).toBe(false);
    expect(isItsItSSuggestion("its time to", ["it's time to"])).toBe(false);
    expect(isItsItSSuggestion("recieve", ["receive"])).toBe(false);
  });

  it("keeps a mixed replacement list out of the class only when it moves on to other fixes", () => {
    // A suggestion set that includes non-its replacements is not the pure class.
    expect(isItsItSSuggestion("its", ["it's", "it is"])).toBe(false);
  });
});
