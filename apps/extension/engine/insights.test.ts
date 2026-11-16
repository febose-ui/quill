import { describe, expect, it } from 'vitest';
import type { Issue } from '@quill/core';
import { goalAdherence } from '@quill/core/goals';
import { DEFAULT_GOALS } from '@quill/extension/shared/messages';
import { computeInsights, emptyInsights, isFiniteInsights } from './insights';

const sampleIssues: Issue[] = [
  {
    ruleId: 'repeated-word',
    category: 'grammar',
    severity: 'warning',
    title: 'Repeated word',
    message: 'You repeated a word.',
    start: 5,
    end: 10,
    original: 'is is',
    replacements: [{ value: 'is' }],
  },
];

describe('extension insights adapter', () => {
  it('aggregates the real core modules into a finite payload', () => {
    const insights = computeInsights({
      text: 'This is is a test.',
      issues: sampleIssues,
      goals: DEFAULT_GOALS,
    });

    expect(isFiniteInsights(insights)).toBe(true);
    expect(insights.stats.words).toBeGreaterThan(0);
    expect(insights.issueCount).toBe(sampleIssues.length);

    const categoryTotal = Object.values(insights.categoryCounts).reduce(
      (sum, count) => sum + (count ?? 0),
      0,
    );
    expect(categoryTotal).toBe(insights.issueCount);

    // The canonical adherence from @quill/core/goals is used verbatim.
    expect(insights.goalAdherence).toBe(goalAdherence(sampleIssues, DEFAULT_GOALS));
  });

  it('returns a finite payload for empty text and no issues', () => {
    const insights = computeInsights({ text: '', issues: [], goals: DEFAULT_GOALS });
    expect(isFiniteInsights(insights)).toBe(true);
    expect(insights.issueCount).toBe(0);
    expect(insights.stats.words).toBe(0);
    expect(insights.goalAdherence).toBe(100);
  });

  it('provides a finite empty fallback and detects non-finite data', () => {
    expect(isFiniteInsights(emptyInsights())).toBe(true);
    const broken = { ...emptyInsights(), goalAdherence: Number.NaN };
    expect(isFiniteInsights(broken)).toBe(false);
  });
});
