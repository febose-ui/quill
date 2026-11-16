import { describe, expect, it } from 'vitest';
import type { Issue, Severity } from '@quill/core';
import { combineIssues, issueIdentity } from './combine';

function issue(
  ruleId: string,
  start: number,
  end: number,
  original: string,
  severity: Severity = 'warning',
): Issue {
  return {
    ruleId,
    category: 'grammar',
    severity,
    title: ruleId,
    message: ruleId,
    start,
    end,
    original,
    replacements: [],
  };
}

describe('combineIssues', () => {
  it('merges issues from every source', () => {
    const result = combineIssues(
      [issue('spell', 0, 3, 'cat')],
      [issue('grammar', 4, 7, 'dog')],
      [issue('readability', 8, 12, 'birds')],
    );

    expect(result.map((i) => i.ruleId)).toEqual(['spell', 'grammar', 'readability']);
  });

  it('deduplicates by ruleId + start + end + original', () => {
    const first = issue('repeated-word', 0, 3, 'the');
    const duplicate = { ...first }; // same identity, different object
    const differentOriginal = issue('repeated-word', 0, 3, 'the ');

    const result = combineIssues([first], [duplicate, differentOriginal]);

    expect(result).toHaveLength(2);
    expect(result.map((i) => i.original)).toEqual(['the', 'the ']);
    // The first occurrence wins.
    expect(result[0]).toBe(first);
  });

  it('sorts by start, then by severity (error > warning > suggestion > info)', () => {
    const result = combineIssues([
      issue('info-issue', 5, 6, 'x', 'info'),
      issue('error-issue', 0, 1, 'a', 'error'),
      issue('warning-issue', 0, 1, 'a', 'warning'),
      issue('suggestion-issue', 3, 4, 'b', 'suggestion'),
      issue('second-error', 0, 1, 'a', 'error'),
    ]);

    expect(result.map((i) => i.ruleId)).toEqual([
      'error-issue',
      'second-error',
      'warning-issue',
      'suggestion-issue',
      'info-issue',
    ]);
  });

  it('does not mutate its inputs or the issues', () => {
    const sourceA = Object.freeze([issue('a', 2, 3, 'b'), issue('b', 0, 1, 'a')]);
    const snapshot = sourceA.map((i) => ({ ...i }));
    const sourceB = Object.freeze([issue('c', 1, 2, 'c')]);

    const result = combineIssues(sourceA, sourceB);

    expect(result).not.toBe(sourceA);
    expect(result).not.toBe(sourceB);
    expect(result).toHaveLength(3);
    expect(sourceA.map((i) => i.ruleId)).toEqual(['a', 'b']);
    expect(sourceA).toEqual(snapshot);
  });

  it('builds a stable identity string', () => {
    expect(issueIdentity(issue('r', 1, 4, 'abc'))).toBe('r\u00001\u00004\u0000abc');
  });

  it('returns an empty list for no sources', () => {
    expect(combineIssues()).toEqual([]);
  });
});
