/**
 * Pure unit tests for the issue grouping helper (no DOM required).
 */
import { describe, expect, it } from 'vitest';
import type { Issue } from '@quill/core';
import { CATEGORY_ORDER, categoryLabel, groupIssuesByCategory } from './grouping';

/** Build a minimal issue of a given category. */
function issue(category: Issue['category'], ruleId: string): Issue {
  return {
    ruleId,
    category,
    severity: 'info',
    title: ruleId,
    message: ruleId,
    start: 0,
    end: 1,
    original: 'a',
    replacements: [],
  };
}

describe('groupIssuesByCategory', () => {
  it('returns no groups for an empty list', () => {
    expect(groupIssuesByCategory([])).toEqual([]);
  });

  it('skips empty categories and emits groups in contract order', () => {
    const groups = groupIssuesByCategory([
      issue('readability', 'hard-text'),
      issue('style', 'weak'),
      issue('spelling', 'typo'),
    ]);

    expect(groups.map((group) => group.category)).toEqual(['spelling', 'style', 'readability']);
    expect(groups.map((group) => group.label)).toEqual(['Spelling', 'Style', 'Readability']);
  });

  it('preserves input order within a group', () => {
    const first = issue('grammar', 'first');
    const second = issue('grammar', 'second');
    const groups = groupIssuesByCategory([first, second]);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.issues).toEqual([first, second]);
  });

  it('ignores categories it does not know about', () => {
    const unknown = { ...issue('grammar', 'x'), category: 'future-category' } as unknown as Issue;
    expect(groupIssuesByCategory([unknown])).toEqual([]);
  });

  it('exposes every contract category with a label', () => {
    expect(CATEGORY_ORDER).toHaveLength(6);
    for (const category of CATEGORY_ORDER) {
      expect(categoryLabel(category)).toBeTruthy();
    }
  });
});
