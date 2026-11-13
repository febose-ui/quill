import { describe, expect, it } from "vitest";
import { StatsStore } from "../src/stats/db.js";
import { splitParagraphs } from "../src/utils/text.js";

describe("StatsStore SQLite persistence", () => {
  it("tracks accepted/dismissed/rewrite events, unique paragraph words, and streakDays", () => {
    const store = new StatsStore(":memory:");
    try {
      const dayMinus2 = new Date(2026, 10, 11, 10, 0, 0);
      const dayMinus1 = new Date(2026, 10, 12, 10, 0, 0);
      const today = new Date(2026, 10, 13, 10, 0, 0);
      const tenDaysAgo = new Date(2026, 10, 3, 10, 0, 0);

      // Old event outside 7-day window
      store.recordEvent("accepted", "correctness", tenDaysAgo);

      // Consecutive 3-day streak ending today
      store.recordEvent("accepted", "correctness", dayMinus2);
      store.recordEvent("accepted", "clarity", dayMinus1);
      store.recordEvent("dismissed", "engagement", dayMinus1);
      store.recordEvent("accepted", "delivery", today);
      store.recordEvent("rewrite", undefined, today);

      const paras = splitParagraphs("Hello world one two.\n\nAnother paragraph here.");
      store.recordCheckedParagraphs(paras, today);
      // Duplicate check on same day should not double-count words
      store.recordCheckedParagraphs(paras, today);

      const weekly = store.getWeeklyStats(today);
      expect(weekly.accepted).toBe(3);
      expect(weekly.byCategory).toEqual({
        correctness: 1,
        clarity: 1,
        engagement: 0,
        delivery: 1,
      });
      expect(weekly.words).toBe(7);
      expect(weekly.streakDays).toBe(3);
    } finally {
      store.close();
    }
  });
});
