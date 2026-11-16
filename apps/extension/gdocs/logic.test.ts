import type { Issue } from '@quill/core';
import { describe, expect, it } from 'vitest';
import { AI_STATUS_LABEL } from './selectors';
import {
  buildFixPlan,
  buildIssueViews,
  findAllCI,
  parseFindCount,
  planSelection,
  queryWindows,
  relocate,
  truncateForCheck,
} from './logic';

function issue(start: number, end: number, text: string, overrides: Partial<Issue> = {}): Issue {
  return {
    ruleId: 'repeated-word',
    category: 'grammar',
    severity: 'suggestion',
    title: 'Repeated word',
    message: 'The word is repeated.',
    start,
    end,
    original: text.slice(start, end),
    replacements: [{ value: 'the' }],
    ...overrides,
  };
}

describe('text search and selection planning', () => {
  const text = 'the quick brown fox the lazy dog'; // "the" at 0 and 20

  it('finds every case-insensitive, non-overlapping occurrence', () => {
    expect(findAllCI('The the THE cat', 'the')).toEqual([0, 4, 8]);
    expect(findAllCI(text, 'the')).toEqual([0, 20]);
    expect(findAllCI('abc', '')).toEqual([]);
  });

  it('grows search windows around the issue without crossing line breaks', () => {
    const windows = queryWindows(text, 20, 23);
    expect(windows[0]?.query).toBe('the');
    expect(windows[1]?.query).toBe('the lazy');
    expect(windows.some((w) => w.query.includes('\n'))).toBe(false);

    const withBreaks = queryWindows('one\nthe two\nthe three', 4, 7);
    expect(withBreaks.every((w) => !w.query.includes('\n'))).toBe(true);
  });

  it('plans occurrence stepping and unique contexts', () => {
    const plan = planSelection(text, 20, 23);
    expect(plan.occurrence).toEqual({ query: 'the', index: 1, total: 2 });
    expect(plan.contexts[0]?.query).toBe('the lazy');
    expect(findAllCI(text, plan.contexts[0]!.query)).toHaveLength(1);
  });

  it('parses Docs match counters', () => {
    expect(parseFindCount('2 of 5')).toEqual({ current: 2, total: 5 });
    expect(parseFindCount('2 de 5')).toEqual({ current: 2, total: 5 });
    expect(parseFindCount('0/0')).toEqual({ current: 0, total: 0 });
    expect(parseFindCount(null)).toBeNull();
    expect(parseFindCount('no numbers')).toBeNull();
  });
});

describe('fix planning', () => {
  it('uses the bare original when it is unique', () => {
    const plan = buildFixPlan('Teh cat', 0, 3, 'The');
    expect(plan).toMatchObject({
      query: 'Teh',
      queryStart: 0,
      queryEnd: 3,
      replacementText: 'The',
      unique: true,
    });
    expect(plan?.occurrence).toBeNull();
  });

  it('uses a unique surrounding window when the word repeats', () => {
    const text = 'the quick brown fox the lazy dog';
    const plan = buildFixPlan(text, 20, 23, 'The');
    expect(plan?.query).toBe('the lazy');
    expect(plan?.replacementText).toBe('The lazy');
    expect(plan?.unique).toBe(true);
  });

  it('falls back to occurrence stepping when no window is unique', () => {
    // Two identical lines: windows never cross the line break, so neither
    // "the" nor any wider window is unique.
    const repeated = 'the\nthe';
    const plan = buildFixPlan(repeated, 0, 3, 'The');
    expect(plan).toMatchObject({ query: 'the', replacementText: 'The', unique: false });
    expect(plan?.occurrence).toEqual({ index: 0, total: 2 });
  });

  it('refuses to plan a fix for empty spans', () => {
    expect(buildFixPlan('   ', 1, 1, 'x')).toBeNull();
  });
});

describe('issue mapping for the side panel', () => {
  it('maps valid issues to context snippets and drops invalid ones', () => {
    const text = 'teh cat teh';
    const views = buildIssueViews(text, [
      issue(0, 3, text, {
        ruleId: 'spelling',
        category: 'spelling',
        severity: 'error',
        replacements: [{ value: 'the' }],
      }),
      issue(8, 11, text),
      issue(5, 9, text, { original: 'xxx' }), // contract violation: original !== slice
      issue(50, 55, text), // out of bounds
    ]);

    expect(views).toHaveLength(2);
    expect(views[0]).toMatchObject({
      key: 'spelling:0:3:teh',
      original: 'teh',
      before: '',
      after: ' cat teh',
      replacement: 'the',
      category: 'spelling',
      severity: 'error',
    });
    expect(views[1]?.before).toBe('teh cat ');
  });

  it('shows no replacement for informational issues', () => {
    const text = 'plain';
    expect(
      buildIssueViews(text, [issue(0, 5, text, { replacements: [] })])[0]?.replacement,
    ).toBeNull();
  });
});

describe('re-anchoring and truncation', () => {
  it('relocates an issue after an edit before it', () => {
    expect(
      relocate('Hello teh world', 'Hi. Hello teh world', { start: 6, end: 9, original: 'teh' }),
    ).toEqual({
      start: 10,
      end: 13,
    });
    expect(
      relocate('Hello teh world', 'Hello teh world', { start: 6, end: 9, original: 'teh' }),
    ).toEqual({
      start: 6,
      end: 9,
    });
    expect(
      relocate('Hello teh world', 'Hello world', { start: 6, end: 9, original: 'teh' }),
    ).toBeNull();
  });

  it('cuts long text at a word boundary and leaves short text alone', () => {
    const text = `${'word '.repeat(20)}end`;
    const cut = truncateForCheck(text, 30);
    expect(cut.truncated).toBe(true);
    expect(cut.text.length).toBeLessThanOrEqual(30);
    expect(text.startsWith(cut.text)).toBe(true);
    expect(truncateForCheck('short', 30)).toEqual({ text: 'short', truncated: false });
  });

  it('exports the literal AI status label', () => {
    expect(AI_STATUS_LABEL).toBe('AI not connected');
  });
});
