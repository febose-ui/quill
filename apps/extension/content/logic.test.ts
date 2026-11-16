import { describe, expect, it } from 'vitest';
import type { Issue } from '@quill/core';
import { buildDecorationPlan, issueToRange } from './logic';

function issue(overrides: Partial<Issue> & Pick<Issue, 'start' | 'end'>): Issue {
  return {
    ruleId: 'test-rule',
    category: 'spelling',
    severity: 'warning',
    title: 'Test',
    message: 'Test issue',
    original: '',
    replacements: [],
    ...overrides,
  };
}

describe('issueToRange', () => {
  it('returns the absolute offsets unchanged for a normal issue', () => {
    expect(issueToRange(issue({ start: 4, end: 9 }))).toEqual({ start: 4, end: 9 });
  });

  it('clamps negative starts to zero', () => {
    expect(issueToRange(issue({ start: -3, end: 5 }))).toEqual({ start: 0, end: 5 });
  });

  it('never produces an end before the start', () => {
    expect(issueToRange(issue({ start: 8, end: 2 }))).toEqual({ start: 8, end: 8 });
  });

  it('floors fractional offsets', () => {
    expect(issueToRange(issue({ start: 1.9, end: 4.2 }))).toEqual({ start: 1, end: 4 });
  });
});

describe('buildDecorationPlan', () => {
  it('builds clamped, sorted ranges from issues', () => {
    const text = 'hello brave world';
    const issues = [
      issue({ ruleId: 'late', start: 13, end: 17, original: 'world' }),
      issue({ ruleId: 'early', start: 0, end: 4, original: 'hell' }),
    ];
    const plan = buildDecorationPlan(text, issues);

    expect(plan.text).toBe(text);
    expect(plan.decorations.map((d) => d.range)).toEqual([
      { start: 0, end: 4 },
      { start: 13, end: 17 },
    ]);
    expect(plan.decorations[0]?.issue.ruleId).toBe('early');
  });

  it('clamps ranges that overflow the text and drops empty ones', () => {
    const plan = buildDecorationPlan('abc', [
      issue({ ruleId: 'overflow', start: 1, end: 99 }),
      issue({ ruleId: 'empty', start: 2, end: 2 }),
      issue({ ruleId: 'before', start: -5, end: 0 }),
    ]);

    expect(plan.decorations).toHaveLength(1);
    expect(plan.decorations[0]?.range).toEqual({ start: 1, end: 3 });
  });

  it('removes duplicate ranges with the same rule id', () => {
    const plan = buildDecorationPlan('abcd', [
      issue({ ruleId: 'dup', start: 0, end: 2 }),
      issue({ ruleId: 'dup', start: 0, end: 2 }),
    ]);
    expect(plan.decorations).toHaveLength(1);
  });

  it('returns an empty plan for no issues', () => {
    expect(buildDecorationPlan('anything', [])).toEqual({ text: 'anything', decorations: [] });
  });
});
