import { describe, expect, it } from 'vitest';
import type { Issue } from '@quill/core';
import { sampleIssues } from './fixtures';
import {
  buildSummary,
  formatIssuePosition,
  issuePriority,
  prioritizeIssues,
  scoreBand,
  scoreLabel,
  whyItMatters,
} from './smart';

function sample(index: number): Issue {
  const value = sampleIssues[index];
  if (!value) throw new Error(`Missing fixture at ${index}`);
  return value;
}

function issue(overrides: Partial<Issue>): Issue {
  return { ...sample(0), ...overrides };
}

describe('issuePriority / prioritizeIssues', () => {
  it('ranks errors above warnings above suggestions', () => {
    expect(issuePriority(issue({ severity: 'error' }))).toBeLessThan(
      issuePriority(issue({ severity: 'warning' })),
    );
    expect(issuePriority(issue({ severity: 'warning' }))).toBeLessThan(
      issuePriority(issue({ severity: 'suggestion' })),
    );
  });

  it('puts most important issues first and leaves the input untouched', () => {
    const input = [
      issue({ ruleId: 'long-sentence', severity: 'suggestion', category: 'style', start: 30 }),
      issue({ ruleId: 'spell-misspelling', severity: 'error', category: 'spelling', start: 10 }),
      issue({ ruleId: 'repeated-word', severity: 'warning', category: 'grammar', start: 20 }),
    ];
    const snapshot = [...input];
    const ordered = prioritizeIssues(input);
    expect(ordered.map((item) => item.ruleId)).toEqual([
      'spell-misspelling',
      'repeated-word',
      'long-sentence',
    ]);
    expect(input).toEqual(snapshot);
  });

  it('breaks ties by position and then by original order', () => {
    const a = issue({ ruleId: 'a', start: 5 });
    const b = issue({ ruleId: 'b', start: 1 });
    const c = issue({ ruleId: 'c', start: 1 });
    expect(prioritizeIssues([a, b, c]).map((item) => item.ruleId)).toEqual(['b', 'c', 'a']);
  });
});

describe('whyItMatters', () => {
  it('uses a rule-specific rationale when one exists', () => {
    expect(whyItMatters(issue({ ruleId: 'repeated-word' }))).toContain('repeated word');
  });

  it('falls back to the category rationale for unknown rules', () => {
    expect(whyItMatters(issue({ ruleId: 'unknown-rule', category: 'capitalization' }))).toContain(
      'capitalization',
    );
  });
});

describe('score bands', () => {
  it('maps numeric scores to labels without NaN', () => {
    expect(scoreBand(95)).toBe('excellent');
    expect(scoreBand(75)).toBe('good');
    expect(scoreBand(60)).toBe('fair');
    expect(scoreBand(20)).toBe('poor');
    expect(scoreBand(Number.NaN)).toBe('poor');
    expect(scoreLabel(95)).toBe('Excellent');
    expect(scoreLabel(Number.NaN)).toBe('Needs work');
  });
});

describe('formatIssuePosition', () => {
  it('formats positions and clamps out-of-range indexes', () => {
    expect(formatIssuePosition(0, 3)).toBe('1 of 3');
    expect(formatIssuePosition(2, 3)).toBe('3 of 3');
    expect(formatIssuePosition(0, 0)).toBe('0 of 0');
    expect(formatIssuePosition(-1, 3)).toBe('1 of 3');
    expect(formatIssuePosition(99, 3)).toBe('3 of 3');
  });
});

describe('buildSummary', () => {
  it('reports a waiting state before insights arrive', () => {
    const summary = buildSummary([], null);
    expect(summary.headline).toBe('Waiting for text');
    expect(summary.band).toBe('poor');
    expect(summary.topIssue).toBeNull();
  });

  it('reports a clean result when there are no issues', () => {
    const summary = buildSummary([], { clarity: 90, engagement: 90, delivery: 90, overall: 92 });
    expect(summary.headline).toBe('Looking good');
    expect(summary.detail).toContain('No issues');
    expect(summary.band).toBe('excellent');
  });

  it('counts issues and highlights the top priority with a rationale', () => {
    const summary = buildSummary(sampleIssues, {
      clarity: 72,
      engagement: 64,
      delivery: 81,
      overall: 74,
    });
    expect(summary.headline).toBe('3 issues to review');
    expect(summary.topIssue?.ruleId).toBe('spell-misspelling');
    expect(summary.detail).toContain('spelling mistake');
    expect(summary.band).toBe('good');
  });

  it('uses the singular form for one issue', () => {
    expect(buildSummary([sample(1)], null).headline).toBe('1 issue to review');
  });
});
