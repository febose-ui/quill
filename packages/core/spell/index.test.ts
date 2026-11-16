import { describe, expect, it } from 'vitest';
import type { CheckContext, Locale, PersonalDictionary } from '@quill/core';
import { createSpellChecker } from './index';

function makePersonal(words: string[] = []): PersonalDictionary {
  const set = new Set(words.map((word) => word.toLowerCase()));
  return {
    has(word) {
      return set.has(word.toLowerCase());
    },
    add(word) {
      set.add(word.toLowerCase());
    },
    remove(word) {
      set.delete(word.toLowerCase());
    },
    words() {
      return [...set];
    },
  };
}

function makeContext(
  text: string,
  locale: Locale = 'en-GB',
  personalDictionary: PersonalDictionary = makePersonal(),
): CheckContext {
  return { text, locale, personalDictionary };
}

describe('createSpellChecker - checkWord', () => {
  it('accepts a correctly spelt word in en-GB', () => {
    expect(createSpellChecker('en-GB').checkWord('colour')).toBe(true);
  });

  it('rejects a known misspelling', () => {
    expect(createSpellChecker('en-GB').checkWord('teh')).toBe(false);
  });

  it('distinguishes en-GB from en-US (British spelling)', () => {
    expect(createSpellChecker('en-GB').checkWord('colour')).toBe(true);
    expect(createSpellChecker('en-US').checkWord('colour')).toBe(false);
  });

  it('distinguishes en-GB from en-US (American spelling)', () => {
    expect(createSpellChecker('en-US').checkWord('color')).toBe(true);
    expect(createSpellChecker('en-GB').checkWord('color')).toBe(false);
  });

  it('defaults to en-GB when no locale is supplied', () => {
    const checker = createSpellChecker();
    expect(checker.checkWord('colour')).toBe(true);
    expect(checker.checkWord('color')).toBe(false);
  });

  it('does not throw on unusual input', () => {
    const checker = createSpellChecker('en-US');
    expect(checker.checkWord('')).toBe(false);
    expect(checker.checkWord(42 as unknown as string)).toBe(false);
    expect(checker.checkWord('x'.repeat(5000))).toBe(false);
  });
});

describe('createSpellChecker - suggest', () => {
  it('returns non-empty suggestions for a known misspelling', () => {
    const suggestions = createSpellChecker('en-GB').suggest('teh');
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions.every((value) => typeof value === 'string')).toBe(true);
  });

  it('returns an empty list for a correctly spelt word', () => {
    expect(createSpellChecker('en-US').suggest('color')).toEqual([]);
  });

  it('does not throw on unusual input', () => {
    const checker = createSpellChecker('en-GB');
    expect(checker.suggest('')).toEqual([]);
    expect(checker.suggest(null as unknown as string)).toEqual([]);
  });

  it('returns no suggestions for a very long token without calling the engine', () => {
    // Regression (BUGS-core-algorithms 1): nspell.suggest() is super-linear and
    // can OOM on a long unknown word. The public API must short-circuit it.
    const checker = createSpellChecker('en-GB');
    const longWord = 'x'.repeat(1000);
    const started = Date.now();
    expect(checker.suggest(longWord)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});

describe('createSpellChecker - check', () => {
  it('reports a misspelling using absolute offsets and an exact original slice', () => {
    const text = 'Please fix teh typo.';
    const issues = createSpellChecker('en-GB').check(makeContext(text));
    expect(issues).toHaveLength(1);
    const issue = issues[0];
    expect(issue).toBeDefined();
    expect(issue?.ruleId).toBe('spelling');
    expect(issue?.category).toBe('spelling');
    expect(issue?.start).toBe(11);
    expect(issue?.end).toBe(14);
    expect(issue?.original).toBe('teh');
    expect(issue?.original).toBe(text.slice(issue!.start, issue!.end));
  });

  it('skips correctly spelt words', () => {
    const issues = createSpellChecker('en-GB').check(makeContext('The colour is nice.'));
    expect(issues).toEqual([]);
  });

  it('skips words present in the personal dictionary', () => {
    const issues = createSpellChecker('en-GB').check(
      makeContext('teh', 'en-GB', makePersonal(['teh'])),
    );
    expect(issues).toEqual([]);
  });

  it('skips a personal word but still reports other misspellings', () => {
    const issues = createSpellChecker('en-GB').check(
      makeContext('teh recieve', 'en-GB', makePersonal(['teh'])),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]?.original).toBe('recieve');
  });

  it('matches personal dictionary words case-insensitively', () => {
    const issues = createSpellChecker('en-GB').check(
      makeContext('Teh', 'en-GB', makePersonal(['teh'])),
    );
    expect(issues).toEqual([]);
  });

  it('honours the locale carried by the check context', () => {
    const checker = createSpellChecker('en-GB');
    expect(checker.check(makeContext('color', 'en-US'))).toEqual([]);
    const gbIssues = checker.check(makeContext('color', 'en-GB'));
    expect(gbIssues).toHaveLength(1);
    expect(gbIssues[0]?.original).toBe('color');
  });

  it('attaches replacements with values and labels from the engine', () => {
    const issues = createSpellChecker('en-GB').check(makeContext('teh'));
    const replacements = issues[0]?.replacements ?? [];
    expect(replacements.length).toBeGreaterThan(0);
    expect(replacements[0]).toMatchObject({ value: expect.any(String), label: expect.any(String) });
    expect(replacements[0]?.value).toBe(replacements[0]?.label);
  });

  it('finds several misspellings in stable left-to-right order', () => {
    const issues = createSpellChecker('en-GB').check(makeContext('teh and wrod are wrong here'));
    expect(issues.map((issue) => issue.original)).toEqual(['teh', 'wrod']);
    expect(issues.map((issue) => issue.start)).toEqual([0, 8]);
    for (const issue of issues) {
      expect(issue.end - issue.start).toBe(issue.original.length);
    }
  });

  it('does not flag apostrophes inside an otherwise correct word', () => {
    expect(createSpellChecker('en-GB').check(makeContext("I don't believe it."))).toEqual([]);
  });

  it('returns no issues for empty text', () => {
    expect(createSpellChecker('en-GB').check(makeContext(''))).toEqual([]);
  });

  it('returns no issues for text without letters', () => {
    expect(createSpellChecker('en-GB').check(makeContext('1234 ... !!!'))).toEqual([]);
  });

  it('never throws on unusual input', () => {
    const checker = createSpellChecker('en-GB');
    expect(checker.check(null as unknown as CheckContext)).toEqual([]);
    expect(checker.check({ ...makeContext('teh'), text: 7 as unknown as string })).toEqual([]);
    const throwingDictionary = {
      has() {
        throw new Error('unavailable');
      },
      add() {},
      remove() {},
      words() {
        return [];
      },
    } satisfies PersonalDictionary;
    expect(checker.check(makeContext('teh', 'en-GB', throwingDictionary)).length).toBe(1);
  });

  it('reports a very long token without generating suggestions (no OOM)', () => {
    // Regression (BUGS-core-algorithms 1): check() must still flag the token,
    // but with no replacements, and must return quickly instead of hanging.
    const longWord = 'x'.repeat(1000);
    const text = `Please check ${longWord} now.`;
    const checker = createSpellChecker('en-GB');
    const started = Date.now();
    const issues = checker.check(makeContext(text));
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(3000);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.original).toBe(longWord);
    expect(issues[0]?.start).toBe(text.indexOf(longWord));
    expect(issues[0]?.replacements).toEqual([]);
  });
});

describe('createSpellChecker - lifecycle', () => {
  it('keeps working after dispose releases the cached engines', () => {
    const checker = createSpellChecker('en-US');
    expect(checker.checkWord('color')).toBe(true);
    checker.dispose();
    expect(checker.checkWord('color')).toBe(true);
    expect(checker.checkWord('colour')).toBe(false);
  });

  it('produces independent checkers for different locales', () => {
    const british = createSpellChecker('en-GB');
    const american = createSpellChecker('en-US');
    expect(british.checkWord('organise')).toBe(true);
    expect(american.checkWord('organise')).toBe(false);
    expect(american.checkWord('organize')).toBe(true);
  });
});
