import type { Issue } from '@quill/core';
import { describe, expect, it } from 'vitest';

import { clampScore, scoreSignals, scoreWriting, type ScoringInput } from './scoreWriting';

/** Build a minimal, well-formed Issue for test purposes. */
function issue(overrides: Partial<Issue> = {}): Issue {
  return {
    ruleId: 'test-rule',
    category: 'grammar',
    severity: 'warning',
    title: 'Test issue',
    message: 'A test issue',
    start: 0,
    end: 1,
    original: 'a',
    replacements: [],
    ...overrides,
  };
}

function expectInRange(input: ScoringInput): void {
  const scores = scoreWriting(input);
  for (const value of [scores.clarity, scores.engagement, scores.delivery, scores.overall]) {
    expect(Number.isFinite(value)).toBe(true);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(100);
  }
}

describe('scoreWriting', () => {
  const cleanText = 'The cat sat on the mat. The dog slept near the door. Birds sang outside.';

  it('returns finite scores in [0,100] for empty text', () => {
    const scores = scoreWriting({ text: '', issues: [] });
    for (const value of [scores.clarity, scores.engagement, scores.delivery, scores.overall]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
  });

  it('gives clean, issue-free text maximum clarity and delivery', () => {
    const scores = scoreWriting({ text: cleanText, issues: [] });
    expect(scores.clarity).toBe(100);
    expect(scores.delivery).toBe(100);
  });

  it('scores fewer issues higher than more issues', () => {
    const one = scoreWriting({ text: cleanText, issues: [issue({ severity: 'error' })] });
    const many = scoreWriting({
      text: cleanText,
      issues: Array.from({ length: 5 }, () => issue({ severity: 'error' })),
    });
    expect(one.clarity).toBeGreaterThan(many.clarity);
    expect(one.delivery).toBeGreaterThan(many.delivery);
    expect(one.overall).toBeGreaterThan(many.overall);
  });

  it('penalises high-severity issues more than low-severity ones', () => {
    const errorText = scoreWriting({ text: cleanText, issues: [issue({ severity: 'error' })] });
    const infoText = scoreWriting({ text: cleanText, issues: [issue({ severity: 'info' })] });
    expect(errorText.clarity).toBeLessThan(infoText.clarity);
    expect(errorText.delivery).toBeLessThan(infoText.delivery);
  });

  it('scores an issue-heavy passage lower overall than its clean version', () => {
    const clean = scoreWriting({ text: cleanText, issues: [] });
    const heavy = scoreWriting({
      text: cleanText,
      issues: Array.from({ length: 8 }, () => issue({ severity: 'error' })),
    });
    expect(heavy.overall).toBeLessThan(clean.overall);
    expect(heavy.clarity).toBeLessThan(clean.clarity);
  });

  it('rewards sentence-length variety over repetitive short sentences', () => {
    // Many short, identical sentences: monotonous and choppy.
    const repetitive = scoreWriting({
      text: 'I like it. I like it. I like it. I like it.',
      issues: [],
    });
    // A mix of short, medium and long sentences: varied rhythm.
    const varied = scoreWriting({
      text:
        'Short sentence. This is a considerably longer sentence that carries more ' +
        'information and detail for the reader. Another brief one. Here is a medium ' +
        'length sentence with a moderate number of words.',
      issues: [],
    });
    expect(varied.engagement).toBeGreaterThan(repetitive.engagement);
    expect(scoreSignals({ text: 'I like it.', issues: [] }).sentenceVariety).toBe(50);
  });

  it('rewards varied word choice over repetition', () => {
    const repetitive = scoreSignals({
      text: 'I like it. I like it. I like it. I like it.',
      issues: [],
    });
    const varied = scoreSignals({
      text: 'I enjoy tea. She prefers coffee. They adore cocoa. We love music.',
      issues: [],
    });
    expect(varied.wordChoice).toBeGreaterThan(repetitive.wordChoice);
  });

  it('uses supplied stats when computing issue density', () => {
    const text = 'The quick brown fox jumps over the lazy dog.';
    const issues = [issue({ severity: 'error' }), issue({ severity: 'error' })];
    const small = scoreWriting({ text, issues, stats: { words: 20, sentences: 1 } });
    const large = scoreWriting({ text, issues, stats: { words: 1000, sentences: 1 } });
    expect(large.clarity).toBeGreaterThan(small.clarity);
    expect(large.delivery).toBeGreaterThan(small.delivery);
  });

  it('clamps extreme issue counts so scores stay finite and in range', () => {
    const input: ScoringInput = {
      text: 'Small text.',
      issues: Array.from({ length: 1000 }, () => issue({ severity: 'error' })),
    };
    const scores = scoreWriting(input);
    expect(scores.clarity).toBe(0);
    expect(scores.delivery).toBe(0);
    expectInRange(input);
  });

  it('sanitises NaN, Infinity and negative stats without producing NaN', () => {
    const base: ScoringInput = { text: cleanText, issues: [issue()] };
    const nan = scoreWriting({ ...base, stats: { words: Number.NaN, sentences: Number.NaN } });
    const infinite = scoreWriting({
      ...base,
      stats: { words: Number.POSITIVE_INFINITY, sentences: -5 },
    });
    const reference = scoreWriting(base);
    expect(nan).toEqual(reference);
    expect(infinite).toEqual(reference);
    expectInRange({ ...base, stats: { words: Number.NaN, sentences: -1 } });
  });

  it('treats Object.prototype keys as malformed severities, not inherited weights', () => {
    const malformed = ['toString', 'constructor', '__proto__', 'hasOwnProperty'];
    const unknown = scoreSignals({
      text: cleanText,
      issues: [issue({ severity: 'wat' as Issue['severity'] })],
    });

    for (const severity of malformed) {
      const input: ScoringInput = {
        text: cleanText,
        issues: [issue({ severity: severity as Issue['severity'] })],
      };
      const signals = scoreSignals(input);
      expect(Number.isFinite(signals.issueDensity)).toBe(true);
      expect(signals.issueDensity).toBe(unknown.issueDensity);

      const scores = scoreWriting(input);
      for (const value of [scores.clarity, scores.engagement, scores.delivery, scores.overall]) {
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
    }
  });

  it('is deterministic: identical input yields identical output', () => {
    const input: ScoringInput = {
      text: cleanText,
      issues: [issue({ severity: 'warning' }), issue({ severity: 'suggestion' })],
      stats: { words: 16, sentences: 3 },
    };
    expect(scoreWriting(input)).toEqual(scoreWriting(input));
  });

  it('keeps overall between the lowest and highest sub-scores', () => {
    const scores = scoreWriting({
      text: cleanText,
      issues: Array.from({ length: 3 }, () => issue({ severity: 'warning' })),
    });
    const subScores = [scores.clarity, scores.engagement, scores.delivery];
    expect(scores.overall).toBeGreaterThanOrEqual(Math.min(...subScores));
    expect(scores.overall).toBeLessThanOrEqual(Math.max(...subScores));
    const expected = 0.4 * scores.clarity + 0.3 * scores.engagement + 0.3 * scores.delivery;
    expect(scores.overall).toBeCloseTo(clampScore(expected), 10);
  });

  it('handles a broad set of unusual inputs without leaving [0,100]', () => {
    const inputs: ScoringInput[] = [
      { text: '', issues: [] },
      { text: '   !!! ??? ... ', issues: [] },
      { text: 'One', issues: [] },
      { text: cleanText, issues: [issue({ severity: 'info' })] },
      {
        text: cleanText,
        issues: Array.from({ length: 50 }, () => issue()),
        stats: { words: 0, sentences: 0 },
      },
    ];
    for (const input of inputs) expectInRange(input);
  });
});
