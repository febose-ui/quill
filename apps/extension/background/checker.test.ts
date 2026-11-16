// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { CheckContext } from '@quill/core';
import { check, checkIssues, createLocalChecker } from './checker';

const context: CheckContext = {
  text: 'A clean sentence.',
  locale: 'en-GB',
  personalDictionary: {
    has: () => false,
    add: () => undefined,
    remove: () => undefined,
    words: () => [],
  },
};

describe('local check placeholder', () => {
  it('returns no issues and keeps the original text', () => {
    expect(checkIssues(context)).toEqual([]);
    expect(check(context)).toEqual({ text: context.text, issues: [] });
  });

  it('implements the Checker shape without any model or network', () => {
    const checker = createLocalChecker();
    checker.request('Hello world', (result) => {
      expect(result).toEqual({ text: 'Hello world', issues: [] });
    });
    expect(checker.flush('Hello world')).toEqual({ text: 'Hello world', issues: [] });
    expect(() => checker.clear()).not.toThrow();
  });
});
