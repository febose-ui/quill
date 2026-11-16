import { describe, expect, it } from 'vitest';
import { dedupeIssues, resolveOverlaps, sortIssues } from './index';
import { makeIssue } from './fixtures';

describe('sortIssues', () => {
  it('sorts by start ascending with deterministic tie-breaks', () => {
    const issues = [
      makeIssue(10, 12, { ruleId: 'c' }),
      makeIssue(2, 8, { ruleId: 'b' }),
      makeIssue(2, 5, { ruleId: 'a' }),
    ];

    const result = sortIssues(issues);

    expect(result.map((issue) => issue.ruleId)).toEqual(['a', 'b', 'c']);
  });

  it('returns a new array and leaves the input untouched', () => {
    const issues = [makeIssue(5, 7), makeIssue(0, 2)];

    const result = sortIssues(issues);

    expect(result).not.toBe(issues);
    expect(issues.map((issue) => issue.start)).toEqual([5, 0]);
    expect(result.map((issue) => issue.start)).toEqual([0, 5]);
  });
});

describe('dedupeIssues', () => {
  it('removes exact duplicate issues, keeping the first occurrence', () => {
    const first = makeIssue(0, 3, { ruleId: 'x', severity: 'warning' });
    const duplicate = makeIssue(0, 3, { ruleId: 'x', severity: 'warning' });
    const distinct = makeIssue(4, 6, { ruleId: 'y' });

    const result = dedupeIssues([first, duplicate, distinct]);

    expect(result).toHaveLength(2);
    expect(result[0]).toBe(first);
    expect(result.map((issue) => issue.ruleId)).toEqual(['x', 'y']);
  });

  it('keeps different rules that flag the same span', () => {
    const spelling = makeIssue(0, 3, { ruleId: 'spelling', category: 'spelling' });
    const style = makeIssue(0, 3, { ruleId: 'style', category: 'style' });

    const result = dedupeIssues([spelling, style, spelling]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['spelling', 'style']);
  });

  it('returns a new array and leaves the input untouched', () => {
    const issues = [makeIssue(0, 3), makeIssue(0, 3)];

    const result = dedupeIssues(issues);

    expect(result).not.toBe(issues);
    expect(issues).toHaveLength(2);
  });
});

describe('resolveOverlaps', () => {
  it('keeps the highest-severity issue in an overlapping region', () => {
    const info = makeIssue(0, 10, { ruleId: 'info', severity: 'info' });
    const suggestion = makeIssue(1, 4, { ruleId: 'suggestion', severity: 'suggestion' });
    const warning = makeIssue(2, 5, { ruleId: 'warning', severity: 'warning' });
    const error = makeIssue(3, 6, { ruleId: 'error', severity: 'error' });

    const result = resolveOverlaps([info, suggestion, warning, error]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['error']);
  });

  it('falls back to the longer match when severities tie', () => {
    const short = makeIssue(2, 4, { ruleId: 'short', severity: 'warning' });
    const long = makeIssue(1, 5, { ruleId: 'long', severity: 'warning' });

    const result = resolveOverlaps([short, long]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['long']);
  });

  it('keeps all issues when none overlap, including adjacent ranges', () => {
    const a = makeIssue(0, 3, { ruleId: 'a' });
    const b = makeIssue(3, 6, { ruleId: 'b' });
    const c = makeIssue(7, 9, { ruleId: 'c' });

    const result = resolveOverlaps([a, b, c]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['a', 'b', 'c']);
  });

  it('keeps non-conflicting issues and drops only the ones covered by a winner', () => {
    const winner = makeIssue(0, 3, { ruleId: 'winner', severity: 'error' });
    const covered = makeIssue(2, 5, { ruleId: 'covered', severity: 'info' });
    const far = makeIssue(6, 9, { ruleId: 'far', severity: 'warning' });

    const result = resolveOverlaps([covered, far, winner]);

    expect(result.map((issue) => issue.ruleId)).toEqual(['winner', 'far']);
  });

  it('produces the same result regardless of input order', () => {
    const a = makeIssue(0, 3, { ruleId: 'a', severity: 'error' });
    const b = makeIssue(5, 8, { ruleId: 'b', severity: 'warning' });
    const c = makeIssue(2, 6, { ruleId: 'c', severity: 'info' });

    const forward = resolveOverlaps([a, b, c]);
    const backward = resolveOverlaps([c, b, a]);

    expect(forward.map((issue) => issue.ruleId)).toEqual(['a', 'b']);
    expect(backward.map((issue) => issue.ruleId)).toEqual(['a', 'b']);
  });

  it('returns a new array and leaves the input untouched', () => {
    const issues = [makeIssue(0, 5, { severity: 'info' }), makeIssue(1, 3, { severity: 'error' })];

    const result = resolveOverlaps(issues);

    expect(result).not.toBe(issues);
    expect(issues).toHaveLength(2);
    expect(issues[0]?.severity).toBe('info');
    expect(result).toHaveLength(1);
    expect(result[0]?.severity).toBe('error');
  });
});
