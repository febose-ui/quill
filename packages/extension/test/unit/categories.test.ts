import { describe, expect, it } from "vitest";
import { CATEGORY_META, scoreColor, sortSuggestions, worstCategory } from "../../src/shared/categories";
import { CATEGORIES, type Category } from "../../src/shared/contract";

describe("CATEGORY_META", () => {
  it("has a label, colours and blurb for every contract category", () => {
    for (const c of CATEGORIES) {
      const m = CATEGORY_META[c];
      expect(m.label.length).toBeGreaterThan(0);
      expect(m.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(m.soft).toMatch(/^rgba\(/);
      expect(m.blurb.length).toBeGreaterThan(0);
    }
    expect(Object.keys(CATEGORY_META).sort()).toEqual([...CATEGORIES].sort());
  });
});

describe("worstCategory", () => {
  it("returns null for no suggestions", () => expect(worstCategory([])).toBeNull());
  it("orders correctness > clarity > engagement > delivery", () => {
    const of = (...cs: Category[]) => worstCategory(cs.map((category) => ({ category })));
    expect(of("delivery", "engagement")).toBe("engagement");
    expect(of("delivery", "clarity", "engagement")).toBe("clarity");
    expect(of("engagement", "correctness", "delivery")).toBe("correctness");
    expect(of("delivery")).toBe("delivery");
  });
});

describe("sortSuggestions", () => {
  it("sorts by severity, then position, without mutating the input", () => {
    const list = [
      { category: "delivery" as const, start: 1 },
      { category: "correctness" as const, start: 9 },
      { category: "correctness" as const, start: 2 },
      { category: "clarity" as const, start: 0 },
    ];
    const copy = [...list];
    expect(sortSuggestions(list).map((s) => `${s.category}:${s.start}`)).toEqual(["correctness:2", "correctness:9", "clarity:0", "delivery:1"]);
    expect(list).toEqual(copy);
  });
});

describe("scoreColor", () => {
  it("maps score bands to colours at the boundaries", () => {
    expect(scoreColor(null)).toBe("#8b8d98");
    expect(scoreColor(100)).toBe(scoreColor(85));
    expect(scoreColor(84)).toBe(scoreColor(65));
    expect(scoreColor(64)).toBe(scoreColor(0));
    expect(new Set([scoreColor(90), scoreColor(70), scoreColor(10), scoreColor(null)]).size).toBe(4);
  });
});
