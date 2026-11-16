// @vitest-environment happy-dom
/**
 * Proves the Mac webview checks text locally in TypeScript (SPEC section 2.2):
 * no Rust/IPC call is involved, a misspelling and a repeated word become real
 * issues, and the full InsightsPayload is finite.
 */
import { describe, expect, it } from 'vitest';
import type { InsightsPayload } from '@quill/core';
import {
  getWordLog,
  localCheck,
  MAC_LOCALE,
  wordGoalProgress,
} from './engine';

const TEXT = 'I recieve teh letter. This is is a test.';

function expectFiniteInsights(insights: InsightsPayload): void {
  for (const value of [
    insights.scores.clarity,
    insights.scores.engagement,
    insights.scores.delivery,
    insights.scores.overall,
    insights.tone.confidence,
    insights.stats.words,
    insights.stats.characters,
    insights.stats.sentences,
    insights.stats.paragraphs,
    insights.stats.readingMinutes,
    insights.goalAdherence,
    insights.issueCount,
  ]) {
    expect(Number.isFinite(value), `expected ${value} to be finite`).toBe(true);
  }
  expect(insights.goalAdherence).toBeGreaterThanOrEqual(0);
  expect(insights.goalAdherence).toBeLessThanOrEqual(100);
}

describe('local TypeScript webview engine', () => {
  it('finds a real misspelling and a repeated word with valid offsets', () => {
    const payload = localCheck(TEXT);

    expect(MAC_LOCALE).toBe('en-GB');
    expect(payload.result.text).toBe(TEXT);

    const spelling = payload.result.issues.filter((issue) => issue.ruleId === 'spelling');
    expect(spelling.map((issue) => issue.original)).toEqual(
      expect.arrayContaining(['recieve', 'teh']),
    );
    expect(spelling.every((issue) => issue.replacements.length > 0)).toBe(true);

    const repeated = payload.result.issues.filter((issue) => issue.ruleId === 'repeated-word');
    expect(repeated).toHaveLength(1);
    expect(repeated[0]?.original).toBe('is is');
    expect(repeated[0]?.category).toBe('grammar');

    for (const issue of payload.result.issues) {
      expect(issue.original).toBe(TEXT.slice(issue.start, issue.end));
      expect(issue.start).toBeGreaterThanOrEqual(0);
      expect(issue.end).toBeLessThanOrEqual(TEXT.length);
    }
  });

  it('produces a finite, internally consistent InsightsPayload', () => {
    const { insights, result } = localCheck(TEXT);

    expectFiniteInsights(insights);
    expect(insights.issueCount).toBe(result.issues.length);
    const total = Object.values(insights.categoryCounts).reduce<number>(
      (sum, count) => sum + (count ?? 0),
      0,
    );
    expect(total).toBe(insights.issueCount);
    expect(insights.stats.words).toBeGreaterThan(0);
  });

  it('is deterministic: the same text yields the same issues and scores', () => {
    const a = localCheck(TEXT);
    const b = localCheck(TEXT);
    expect(b.result.issues).toEqual(a.result.issues);
    expect(b.insights.scores).toEqual(a.insights.scores);
    expect(b.insights.tone).toEqual(a.insights.tone);
    expect(b.insights.goalAdherence).toBe(a.insights.goalAdherence);
  });

  it('handles empty text with a finite payload and no issues', () => {
    const { result, insights } = localCheck('');
    expect(result.issues).toEqual([]);
    expect(insights.issueCount).toBe(0);
    expect(insights.stats.words).toBe(0);
    expect(insights.tone.label).toBe('neutral');
    expectFiniteInsights(insights);
  });

  it('exposes locally computed analytics helpers', () => {
    expect(wordGoalProgress(TEXT)).toBeGreaterThanOrEqual(0);
    expect(wordGoalProgress(TEXT)).toBeLessThanOrEqual(100);
    expect(Array.isArray(getWordLog())).toBe(true);
    for (const entry of getWordLog()) {
      expect(Number.isFinite(entry.words)).toBe(true);
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
