import { describe, expect, it } from "vitest";
import { StatsStore } from "../src/stats/db.js";
import type { Suggestion } from "../src/types.js";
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

  it("learns from dismissals and mutes patterns the user keeps rejecting", () => {
    const store = new StatsStore(":memory:");
    try {
      const sug = (original: string, title = "Wordy phrase"): Suggestion => ({
        id: "x", start: 0, end: original.length, original, replacements: ["better"],
        category: "clarity", title, message: "Try another word.", source: "rules",
      });

      // Two dismissals are tolerated.
      store.recordFeedback("dismissed", { original: "utilize", title: "Wordy phrase", category: "clarity" });
      store.recordFeedback("dismissed", { original: "utilize", title: "Wordy phrase", category: "clarity" });
      expect(store.isMuted(sug("utilize"))).toBe(false);

      // The third dismissal mutes the pattern across future rechecks.
      store.recordFeedback("dismissed", { original: "utilize", title: "Wordy phrase", category: "clarity" });
      expect(store.isMuted(sug("utilize"))).toBe(true);
      expect(store.isMuted(sug("something else"))).toBe(false);
      expect(store.mutedCount()).toBe(1);

      // A later accept unmutes it.
      store.recordFeedback("accepted", { original: "utilize", title: "Wordy phrase" });
      expect(store.isMuted(sug("utilize"))).toBe(false);

      // Explicit "Never show this again" mutes immediately.
      store.recordFeedback("dismissed", {
        original: "just maybe", title: "Hedging language", category: "delivery", mute: true,
      });
      expect(store.isMuted(sug("just maybe", "Hedging language"))).toBe(true);

      // Explicit fingerprints work when the client supplies one.
      store.recordFeedback("dismissed", { fingerprint: "custom:fp", mute: true });
      expect(store.mutedCount()).toBe(2);
    } finally {
      store.close();
    }
  });
});

describe("words checked while typing", () => {
  const count = (...checks: string[]) => {
    const store = new StatsStore(":memory:");
    for (const text of checks) store.recordCheckedParagraphs(splitParagraphs(text));
    const { words } = store.getWeeklyStats();
    store.close();
    return words;
  };

  it("counts a paragraph once, at its latest length", () => {
    expect(count("I went", "I went to the", "I went to the shop today.", "I went to the new shop today.")).toBe(7);
  });

  it("counts different paragraphs separately, and an old one again only once", () => {
    const first = "The weather was lovely all week.";
    const second = "Nobody expected the train to be early.";
    expect(count(first, `${first}\n\n${second}`, second, first)).toBe(13);
  });

  it("keeps two similar paragraphs that are in the text together", () => {
    expect(count("Dear Ana, thank you.\n\nDear Bea, thank you.")).toBe(8);
  });
});
