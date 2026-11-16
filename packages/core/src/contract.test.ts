import { describe, expect, it } from 'vitest';
import type { Issue } from './types';

describe('shared contract', () => {
  it('describes an issue with absolute offsets and replacements', () => {
    const issue: Issue = {
      ruleId: 'smoke',
      category: 'style',
      severity: 'info',
      title: 'Contract smoke test',
      message: 'The shared Issue shape compiles.',
      start: 0,
      end: 4,
      original: 'test',
      replacements: [],
    };
    expect(issue.original).toBe('test');
    expect(issue.end - issue.start).toBe(issue.original.length);
  });
});
