// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { CheckContext, PersonalDictionary } from '@quill/core';
import { check, checkIssues, checkText, createLocalChecker } from './checker';

function makeDictionary(...words: string[]): PersonalDictionary {
  const set = new Set(words);
  return {
    has: (word) => set.has(word),
    add: (word) => {
      set.add(word);
    },
    remove: (word) => {
      set.delete(word);
    },
    words: () => [...set],
  };
}

function context(text: string, dictionary = makeDictionary()): CheckContext {
  return { text, locale: 'en-GB', personalDictionary: dictionary };
}

describe('background checker wired to the real offline engine', () => {
  it('checkIssues returns real grammar issues with valid offsets', () => {
    const text = 'This is is a test.';
    const issues = checkIssues(context(text));
    const repeated = issues.filter((issue) => issue.ruleId === 'repeated-word');
    expect(repeated).toHaveLength(1);
    expect(repeated[0]?.original).toBe('is is');
    for (const issue of issues) {
      expect(issue.original).toBe(text.slice(issue.start, issue.end));
    }
  });

  it('check keeps the CheckResult shape and honours the personal dictionary', () => {
    const text = 'I recieve the letter.';
    const plain = check(context(text));
    expect(plain.text).toBe(text);
    expect(plain.issues.some((issue) => issue.original === 'recieve')).toBe(true);

    const withWord = check(context(text, makeDictionary('recieve')));
    expect(withWord.issues.some((issue) => issue.original === 'recieve')).toBe(false);
  });

  it('exposes checkText(text, locale, personalDictionary)', () => {
    const issues = checkText('This is is a test.', 'en-GB', makeDictionary());
    expect(issues.some((issue) => issue.ruleId === 'repeated-word')).toBe(true);
  });

  it('implements the Checker shape backed by the real engine', () => {
    const checker = createLocalChecker('en-GB');
    const result = checker.flush('I recieve teh parcel.');
    expect(result.text).toBe('I recieve teh parcel.');
    expect(result.issues.some((issue) => issue.ruleId === 'spelling')).toBe(true);
    expect(() => checker.clear()).not.toThrow();

    let delivered: unknown;
    checker.request('This is is a test.', (value) => {
      delivered = value;
    });
    expect(delivered).toMatchObject({ text: 'This is is a test.' });
  });
});
