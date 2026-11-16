import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type {
  Category,
  Issue,
  ScoreSet,
  Severity,
  TextStats,
  ToneResult,
  WritingGoals,
} from '@quill/core';
import { goalAdherence } from '@quill/core/goals';
import { buildInsights, type InsightsInput } from './index';

function makeIssue(category: Category, ruleId = `rule-${category}`): Issue {
  return {
    ruleId,
    category,
    severity: 'warning',
    title: ruleId,
    message: ruleId,
    start: 0,
    end: 1,
    original: 'x',
    replacements: [],
  };
}

const scores: ScoreSet = { clarity: 80, engagement: 70, delivery: 90, overall: 80 };
const tone: ToneResult = { label: 'friendly', confidence: 0.8, evidence: ['thanks'] };
const stats: TextStats = {
  words: 100,
  characters: 500,
  sentences: 5,
  paragraphs: 1,
  readingMinutes: 1,
};
const goals: WritingGoals = {
  formality: 'neutral',
  audience: 'general',
  domain: 'general',
  intent: 'inform',
  tone: 'general',
  dailyWordGoal: 500,
};

function makeInput(overrides: Partial<InsightsInput> = {}): InsightsInput {
  return {
    text: 'Thanks for your help.',
    issues: [],
    scores,
    tone,
    stats,
    goals,
    ...overrides,
  };
}

function sumCounts(counts: Partial<Record<Category, number>>): number {
  return Object.values(counts).reduce((total: number, n) => total + (n ?? 0), 0);
}

describe('buildInsights', () => {
  it('passes scores, tone and stats through unchanged', () => {
    const result = buildInsights(makeInput());
    expect(result.scores).toBe(scores);
    expect(result.tone).toBe(tone);
    expect(result.stats).toBe(stats);
  });

  it('counts issues by category and the counts sum to issueCount', () => {
    const issues = [
      makeIssue('spelling'),
      makeIssue('spelling'),
      makeIssue('grammar'),
      makeIssue('style'),
    ];
    const result = buildInsights(makeInput({ issues }));

    expect(result.issueCount).toBe(4);
    expect(result.categoryCounts).toEqual({ spelling: 2, grammar: 1, style: 1 });
    expect(sumCounts(result.categoryCounts)).toBe(result.issueCount);
  });

  it('counts an unexpected category so the counts still sum to issueCount', () => {
    const issues = [makeIssue('spelling'), makeIssue('not-a-category' as Category)];
    const result = buildInsights(makeInput({ issues }));

    expect(result.issueCount).toBe(2);
    expect(sumCounts(result.categoryCounts)).toBe(2);
  });

  it('does not mutate the input', () => {
    const input = makeInput({ issues: [makeIssue('grammar')] });
    const snapshot = structuredClone(input);

    buildInsights(input);

    expect(input).toEqual(snapshot);
  });

  it('handles empty input safely', () => {
    const emptyStats: TextStats = {
      words: 0,
      characters: 0,
      sentences: 0,
      paragraphs: 0,
      readingMinutes: 0,
    };
    const result = buildInsights(makeInput({ text: '', issues: [], stats: emptyStats }));

    expect(result.issueCount).toBe(0);
    expect(result.categoryCounts).toEqual({});
    expect(result.goalAdherence).toBe(100);
    expect(Number.isFinite(result.goalAdherence)).toBe(true);
  });

  it('keeps goalAdherence finite and clamped to [0,100] for extreme inputs', () => {
    const manyIssues = Array.from({ length: 1000 }, () => makeIssue('grammar'));
    const heavy = buildInsights(makeInput({ issues: manyIssues, stats: { ...stats, words: 1 } }));

    expect(Number.isFinite(heavy.goalAdherence)).toBe(true);
    expect(heavy.goalAdherence).toBeGreaterThanOrEqual(0);
    expect(heavy.goalAdherence).toBeLessThanOrEqual(100);
    expect(heavy.goalAdherence).toBe(0);

    const weirdStats = buildInsights(
      makeInput({ issues: [makeIssue('style')], stats: { ...stats, words: Number.NaN } }),
    );
    expect(Number.isFinite(weirdStats.goalAdherence)).toBe(true);
    expect(weirdStats.goalAdherence).toBeGreaterThanOrEqual(0);
    expect(weirdStats.goalAdherence).toBeLessThanOrEqual(100);

    const weirdGoals = buildInsights(
      makeInput({ issues: [makeIssue('style')], goals: undefined as unknown as WritingGoals }),
    );
    expect(Number.isFinite(weirdGoals.goalAdherence)).toBe(true);
    expect(weirdGoals.goalAdherence).toBeGreaterThanOrEqual(0);
    expect(weirdGoals.goalAdherence).toBeLessThanOrEqual(100);
  });

  it('lowers adherence as goals get stricter', () => {
    // Correctness issues are never relaxed by goals; use a style issue, which
    // the canonical policy drops under casual formality and keeps otherwise.
    const lenient = buildInsights(
      makeInput({
        issues: [makeIssue('style')],
        goals: { ...goals, formality: 'casual' },
      }),
    ).goalAdherence;
    const strict = buildInsights(
      makeInput({
        issues: [makeIssue('style')],
        goals: { ...goals, formality: 'formal' },
      }),
    ).goalAdherence;

    expect(strict).toBeLessThan(lenient);
  });

  it('standalone fallback matches the canonical goals formula exactly', () => {
    const withSeverity = (category: Category, severity: Severity): Issue => ({
      ...makeIssue(category),
      severity,
    });

    const scenarios: Array<{ issues: Issue[]; goals: WritingGoals; stats: TextStats }> = [
      { issues: [], goals, stats },
      { issues: [withSeverity('grammar', 'info')], goals, stats },
      { issues: [withSeverity('grammar', 'error')], goals, stats },
      {
        issues: [withSeverity('grammar', 'error'), withSeverity('spelling', 'error')],
        goals,
        stats,
      },
      {
        issues: [withSeverity('style', 'warning')],
        goals: { ...goals, formality: 'casual' },
        stats,
      },
      {
        issues: [withSeverity('readability', 'suggestion'), withSeverity('style', 'warning')],
        goals: {
          ...goals,
          formality: 'casual',
          audience: 'academic',
          domain: 'creative',
          intent: 'tellStory',
          tone: 'friendly',
        },
        stats: { ...stats, words: 1 },
      },
      {
        issues: Array.from({ length: 25 }, () => withSeverity('spelling', 'error')),
        goals,
        stats: { ...stats, words: 1 },
      },
    ];

    for (const scenario of scenarios) {
      const expected = goalAdherence(scenario.issues, scenario.goals);
      const actual = buildInsights(makeInput(scenario)).goalAdherence;
      expect(actual).toBe(expected);
    }
  });

  it('prefers a supplied canonical goalAdherence and clamps it', () => {
    const base = {
      text: 'Hello world.',
      issues: [],
      scores: { clarity: 90, engagement: 80, delivery: 85, overall: 85 },
      tone: { label: 'neutral' as const, confidence: 0, evidence: [] },
      stats: { words: 2, characters: 12, sentences: 1, paragraphs: 1, readingMinutes: 0.01 },
      goals: {
        formality: 'neutral' as const,
        audience: 'general' as const,
        domain: 'general' as const,
        intent: 'inform' as const,
        tone: 'general' as const,
        dailyWordGoal: 1000,
      },
    };
    expect(buildInsights({ ...base, goalAdherence: 73 }).goalAdherence).toBe(73);
    expect(buildInsights({ ...base, goalAdherence: 500 }).goalAdherence).toBe(100);
    expect(buildInsights({ ...base, goalAdherence: -4 }).goalAdherence).toBe(0);
  });

  it('has no sibling subpath imports, AI/model imports or network calls in shipped source', () => {
    const files = ['index.ts', 'buildInsights.ts'];
    for (const file of files) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      expect(source).not.toMatch(
        /from\s+['"]@quill\/core\/(scoring|tone|analytics|goals|grammar\/advanced)['"]/,
      );
      expect(source).not.toMatch(/\bfetch\s*\(/);
      expect(source).not.toMatch(/XMLHttpRequest|WebSocket|axios|ollama|languagetool/i);
    }
  });
});
