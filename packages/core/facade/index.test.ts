import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckContext, Issue, PersonalDictionary } from '@quill/core';
import { createQuillCheck } from './index';

function issue(ruleId: string, start: number, end: number, original: string): Issue {
  return {
    ruleId,
    category: 'grammar',
    severity: 'warning',
    title: ruleId,
    message: ruleId,
    start,
    end,
    original,
    replacements: [],
  };
}

function dictionary(): PersonalDictionary {
  return {
    has: () => false,
    add: () => undefined,
    remove: () => undefined,
    words: () => [],
  };
}

describe('createQuillCheck', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes the Checker surface', () => {
    const checker = createQuillCheck();

    expect(typeof checker.request).toBe('function');
    expect(typeof checker.flush).toBe('function');
    expect(typeof checker.clear).toBe('function');
  });

  it('combines issues from multiple injected sources into one result', () => {
    const checker = createQuillCheck({
      spell: () => [issue('spell', 0, 3, 'cat')],
      grammar: () => [issue('grammar', 4, 7, 'dog')],
      readability: () => [issue('readability', 8, 12, 'bird')],
    });

    const result = checker.flush('cat dog bird');

    expect(result.text).toBe('cat dog bird');
    expect(result.issues.map((i) => i.ruleId)).toEqual(['spell', 'grammar', 'readability']);
  });

  it('deduplicates issues produced by more than one checker', () => {
    const duplicate = issue('repeated-word', 0, 3, 'the');
    const checker = createQuillCheck({
      spell: () => [duplicate],
      grammar: () => [{ ...duplicate }],
    });

    expect(checker.flush('the').issues).toHaveLength(1);
  });

  it('sorts combined issues by start then severity', () => {
    const checker = createQuillCheck({
      spell: () => [{ ...issue('late-info', 6, 7, 'd'), severity: 'info' as const }],
      grammar: () => [
        { ...issue('early-warning', 0, 1, 'a'), severity: 'warning' as const },
        { ...issue('early-error', 0, 1, 'a'), severity: 'error' as const },
      ],
    });

    expect(checker.flush('a b c d').issues.map((i) => i.ruleId)).toEqual([
      'early-error',
      'early-warning',
      'late-info',
    ]);
  });

  it('passes text, locale and personal dictionary through in the CheckContext', () => {
    const pd = dictionary();
    let seen: CheckContext | undefined;

    const checker = createQuillCheck({
      locale: 'en-US',
      personalDictionary: pd,
      spell: (ctx) => {
        seen = ctx;
        return [];
      },
    });

    checker.flush('hello');

    expect(seen).toBeDefined();
    expect(seen?.text).toBe('hello');
    expect(seen?.locale).toBe('en-US');
    expect(seen?.personalDictionary).toBe(pd);
  });

  it('uses en-GB and a usable dictionary by default', () => {
    let seen: CheckContext | undefined;
    const checker = createQuillCheck({
      grammar: (ctx) => {
        seen = ctx;
        return [];
      },
    });

    checker.flush('hello');

    expect(seen?.locale).toBe('en-GB');
    expect(typeof seen?.personalDictionary.has).toBe('function');
  });

  it('forwards options in the CheckContext to injected checkers', () => {
    const flags = { checkGrammar: false, checkSpelling: true };
    let seen: CheckContext | undefined;

    const checker = createQuillCheck({
      options: flags,
      grammar: (ctx) => {
        seen = ctx;
        return [];
      },
    });
    checker.flush('hello');

    expect(seen?.options).toBe(flags);
    expect(seen?.options).toEqual({ checkGrammar: false, checkSpelling: true });
  });

  it('rechecks after the personal dictionary changes (cache invalidation)', () => {
    const words = new Set<string>();
    const pd: PersonalDictionary = {
      has: (word) => words.has(word),
      add: (word) => {
        words.add(word);
      },
      remove: (word) => {
        words.delete(word);
      },
      words: () => [...words],
    };
    const spell = vi.fn((ctx: CheckContext) =>
      ctx.personalDictionary.has('hello') ? [] : [issue('spell', 0, 5, 'hello')],
    );
    const checker = createQuillCheck({ personalDictionary: pd, spell });

    expect(checker.flush('hello').issues).toHaveLength(1);
    expect(spell).toHaveBeenCalledTimes(1);

    pd.add('hello');
    expect(checker.flush('hello').issues).toEqual([]);
    expect(spell).toHaveBeenCalledTimes(2);
  });

  it('returns no issues when every checker uses the no-op default', () => {
    expect(createQuillCheck().flush('any text, nothing found').issues).toEqual([]);
  });

  it('does not throw when an injected checker throws', () => {
    const checker = createQuillCheck({
      spell: () => {
        throw new Error('boom');
      },
      grammar: () => [issue('ok', 0, 1, 'a')],
    });

    expect(checker.flush('a').issues.map((i) => i.ruleId)).toEqual(['ok']);
  });

  it('forwards debounceMs to the wrapped checker', () => {
    vi.useFakeTimers();
    const spell = vi.fn(() => []);
    const checker = createQuillCheck({ spell, debounceMs: 50 });
    const cb = vi.fn();

    checker.request('x', cb);
    vi.advanceTimersByTime(49);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(spell).toHaveBeenCalledTimes(1);
  });

  it('clear() cancels pending debounced work and empties the cache', () => {
    vi.useFakeTimers();
    const spell = vi.fn(() => []);
    const checker = createQuillCheck({ spell });
    const cb = vi.fn();

    checker.request('abc', cb);
    expect(vi.getTimerCount()).toBe(1);

    checker.clear();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(200);
    expect(cb).not.toHaveBeenCalled();
    expect(spell).not.toHaveBeenCalled();

    checker.flush('abc');
    expect(spell).toHaveBeenCalledTimes(1);
  });

  it('does not mutate injected results', () => {
    const issues = [issue('b', 2, 3, 'c'), issue('a', 0, 1, 'a')];
    const checker = createQuillCheck({ spell: () => issues });

    checker.flush('a c');

    expect(issues.map((i) => i.ruleId)).toEqual(['b', 'a']);
  });
});
