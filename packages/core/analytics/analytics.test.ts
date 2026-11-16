import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WritingGoals } from '@quill/core';
import {
  currentStreak,
  exportWordLog,
  goalProgress,
  hydrateWordLog,
  recordWords,
  textStats,
  weeklyStats,
} from './index';
import { resetWordLog } from './storage';

function makeGoals(dailyWordGoal: number): WritingGoals {
  return {
    formality: 'neutral',
    audience: 'general',
    domain: 'general',
    intent: 'inform',
    tone: 'general',
    dailyWordGoal,
  };
}

/** Local-noon Date helper so date keys are deterministic in any timezone. */
function localDate(year: number, monthIndex: number, day: number): Date {
  return new Date(year, monthIndex, day, 12, 0, 0);
}

describe('textStats', () => {
  it('returns all zeros for empty text', () => {
    expect(textStats('')).toEqual({
      words: 0,
      characters: 0,
      sentences: 0,
      paragraphs: 0,
      readingMinutes: 0,
    });
  });

  it('computes exact counts and reading time for a known text', () => {
    const text =
      'The quick brown fox jumps over the lazy dog. ' +
      'It was a bright, sunny morning, and the birds were singing in the trees! ' +
      'We decided to run all the way home?';
    const stats = textStats(text);

    // 9 + 14 + 8 words across the three sentences.
    expect(stats.words).toBe(31);
    expect(stats.characters).toBe(text.length);
    expect(stats.sentences).toBe(3);
    expect(stats.paragraphs).toBe(1);
    expect(stats.readingMinutes).toBe(31 / 200);
  });

  it('counts paragraphs separated by one or more blank lines', () => {
    const stats = textStats(
      'First paragraph line one.\nStill the first paragraph.\n\n' +
        'Second paragraph.\n\n\nThird paragraph.',
    );
    expect(stats.paragraphs).toBe(3);
    expect(stats.sentences).toBe(4);
    expect(stats.words).toBe(12);
  });

  it('treats a single newline as the same paragraph', () => {
    expect(textStats('Line one.\nLine two.').paragraphs).toBe(1);
  });

  it('does not split sentences on abbreviations, initials or decimals', () => {
    const stats = textStats('Mr. Smith paid 3.50 dollars. That is all.');
    expect(stats.sentences).toBe(2);
  });

  it('counts a trailing unterminated sentence', () => {
    expect(textStats('Just one sentence without a full stop').sentences).toBe(1);
  });

  it('treats whitespace-only text as having no words or sentences', () => {
    const stats = textStats('   \n\t  ');
    expect(stats.words).toBe(0);
    expect(stats.sentences).toBe(0);
    expect(stats.paragraphs).toBe(0);
    expect(stats.readingMinutes).toBe(0);
  });
});

describe('goalProgress', () => {
  const statsWithWords = (words: number) => ({
    words,
    characters: words * 5,
    sentences: 1,
    paragraphs: 1,
    readingMinutes: words / 200,
  });

  it('is 0 with no words', () => {
    expect(goalProgress(statsWithWords(0), makeGoals(100))).toBe(0);
  });

  it('is proportional below the goal', () => {
    expect(goalProgress(statsWithWords(50), makeGoals(100))).toBe(50);
    expect(goalProgress(statsWithWords(25), makeGoals(100))).toBe(25);
  });

  it('reaches exactly 100 at the goal and clamps above it', () => {
    expect(goalProgress(statsWithWords(100), makeGoals(100))).toBe(100);
    expect(goalProgress(statsWithWords(500), makeGoals(100))).toBe(100);
  });

  it('always stays within [0, 100]', () => {
    for (const words of [-10, 0, 1, 99, 100, 101, 1000]) {
      const progress = goalProgress(statsWithWords(words), makeGoals(100));
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThanOrEqual(100);
    }
  });

  it('returns 0 for a missing or invalid goal', () => {
    expect(goalProgress(statsWithWords(50), makeGoals(0))).toBe(0);
    expect(goalProgress(statsWithWords(50), makeGoals(-100))).toBe(0);
    expect(goalProgress(statsWithWords(50), makeGoals(Number.NaN))).toBe(0);
  });

  it('returns 0 for invalid word counts', () => {
    expect(goalProgress(statsWithWords(Number.NaN), makeGoals(100))).toBe(0);
  });
});

describe('recordWords / weeklyStats', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(localDate(2024, 2, 10)); // 10 March 2024 (local noon)
    resetWordLog();
  });

  afterEach(() => {
    resetWordLog();
    vi.useRealTimers();
  });

  it('returns seven consecutive days ending today, oldest first', () => {
    const weekly = weeklyStats();
    expect(weekly).toHaveLength(7);
    expect(weekly[0]).toEqual({ date: '2024-03-04', words: 0 });
    expect(weekly[6]).toEqual({ date: '2024-03-10', words: 0 });
  });

  it('records words for a supplied date and surfaces them in that day only', () => {
    recordWords(100, localDate(2024, 2, 10));
    recordWords(50, localDate(2024, 2, 8));

    const weekly = weeklyStats();
    expect(weekly[6]).toEqual({ date: '2024-03-10', words: 100 });
    expect(weekly[5]).toEqual({ date: '2024-03-09', words: 0 });
    expect(weekly[4]).toEqual({ date: '2024-03-08', words: 50 });
  });

  it('defaults to today and accumulates repeated records', () => {
    recordWords(30);
    recordWords(20);
    expect(weeklyStats()[6]).toEqual({ date: '2024-03-10', words: 50 });
  });

  it('ignores non-positive and non-finite counts', () => {
    recordWords(0);
    recordWords(-5);
    recordWords(Number.NaN);
    expect(weeklyStats().every((day) => day.words === 0)).toBe(true);
  });
});

describe('exportWordLog / hydrateWordLog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(localDate(2024, 2, 10));
    resetWordLog();
  });

  afterEach(() => {
    resetWordLog();
    vi.useRealTimers();
  });

  it('exports recorded days as a deterministic, ascending-by-date list', () => {
    recordWords(20, localDate(2024, 2, 8));
    recordWords(50, localDate(2024, 2, 10));
    recordWords(10, localDate(2024, 2, 9));

    expect(exportWordLog()).toEqual([
      { date: '2024-03-08', words: 20 },
      { date: '2024-03-09', words: 10 },
      { date: '2024-03-10', words: 50 },
    ]);
  });

  it('round-trips through hydrate: restore, add more, export again', () => {
    hydrateWordLog([
      { date: '2024-03-08', words: 20 },
      { date: '2024-03-10', words: 50 },
    ]);
    expect(weeklyStats()[4]).toEqual({ date: '2024-03-08', words: 20 });
    expect(weeklyStats()[6]).toEqual({ date: '2024-03-10', words: 50 });
    expect(currentStreak()).toBe(1);

    recordWords(5, localDate(2024, 2, 9));
    expect(exportWordLog()).toEqual([
      { date: '2024-03-08', words: 20 },
      { date: '2024-03-09', words: 5 },
      { date: '2024-03-10', words: 50 },
    ]);
  });

  it('replaces the current log and ignores malformed entries', () => {
    recordWords(999, localDate(2024, 2, 10)); // should be discarded by hydrate
    hydrateWordLog([
      { date: '2024-03-09', words: 15 },
      { date: '', words: 5 },
      { date: '2024-03-08', words: Number.NaN },
      { date: '2024-03-07', words: -3 },
      { date: '2024-03-09', words: 5 }, // duplicate date accumulates
    ]);

    expect(exportWordLog()).toEqual([{ date: '2024-03-09', words: 20 }]);
    expect(weeklyStats()[6]).toEqual({ date: '2024-03-10', words: 0 });
  });

  it('returns fresh copies so callers cannot mutate the log', () => {
    recordWords(42, localDate(2024, 2, 10));
    const snapshot = exportWordLog();
    const first = snapshot[0];
    if (!first) throw new Error('expected one entry');
    first.words = 1000;
    expect(exportWordLog()).toEqual([{ date: '2024-03-10', words: 42 }]);
  });
});

describe('currentStreak', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(localDate(2024, 2, 10)); // 10 March 2024 (local noon)
    resetWordLog();
  });

  afterEach(() => {
    resetWordLog();
    vi.useRealTimers();
  });

  it('is 0 when nothing has been recorded', () => {
    expect(currentStreak()).toBe(0);
  });

  it('counts consecutive days ending today', () => {
    recordWords(10, localDate(2024, 2, 8));
    recordWords(10, localDate(2024, 2, 9));
    recordWords(10, localDate(2024, 2, 10));
    expect(currentStreak()).toBe(3);
  });

  it('does not break an existing streak when today has no words yet', () => {
    recordWords(10, localDate(2024, 2, 8));
    recordWords(10, localDate(2024, 2, 9));
    // No record for today (10 March).
    expect(currentStreak()).toBe(2);
  });

  it('stops at the first gap', () => {
    recordWords(10, localDate(2024, 2, 8));
    recordWords(10, localDate(2024, 2, 10)); // gap on 9 March
    expect(currentStreak()).toBe(1);
  });

  it('spans month and year boundaries', () => {
    vi.setSystemTime(localDate(2025, 0, 1)); // 1 January 2025
    recordWords(10, localDate(2024, 11, 30));
    recordWords(10, localDate(2024, 11, 31));
    recordWords(10, localDate(2025, 0, 1));
    expect(currentStreak()).toBe(3);
  });
});
