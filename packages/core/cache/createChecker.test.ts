import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckResult, Issue, Replacement } from '@quill/core';
import { analyzeReadability } from '@quill/core/readability';
import { createChecker } from './index';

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

describe('createChecker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces requests and lets the newest one win', () => {
    const check = vi.fn(() => []);
    const checker = createChecker(check);
    const first = vi.fn();
    const second = vi.fn();

    checker.request('a', first);
    checker.request('ab', second);

    vi.advanceTimersByTime(119);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second.mock.calls[0]?.[0].text).toBe('ab');
  });

  it('honours a custom debounce delay', () => {
    const checker = createChecker(() => [], { debounceMs: 50 });
    const cb = vi.fn();

    checker.request('x', cb);
    vi.advanceTimersByTime(49);
    expect(cb).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('serves identical text from the cache', () => {
    const check = vi.fn(() => []);
    const checker = createChecker(check);

    checker.flush('hello');
    checker.flush('hello');
    checker.flush('hello');

    expect(check).toHaveBeenCalledTimes(1);
  });

  it('tells the raw check where the unchanged prefix ends', () => {
    const check = vi.fn((_text: string, _fromIndex: number): Issue[] => []);
    const checker = createChecker(check);

    checker.flush('hello world');
    check.mockClear();
    checker.flush('hello world again');

    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.calls[0]?.[0]).toBe('hello world again');
    expect(check.mock.calls[0]?.[1]).toBe('hello world'.length);
  });

  it('reuses cached prefix issues and only adds new ones', () => {
    const checker = createChecker((_text, fromIndex) => {
      if (fromIndex === 0) {
        return [issue('r', 0, 5, 'hello')];
      }
      // A raw check that returns issues for the whole text; prefix ones must
      // be deduplicated against the cache.
      return [issue('r', 0, 5, 'hello'), issue('r', 6, 11, 'world')];
    });

    checker.flush('hello');
    const result = checker.flush('hello world');

    expect(result.text).toBe('hello world');
    expect(result.issues).toHaveLength(2);
    expect(result.issues.map((i) => i.original)).toEqual(['hello', 'world']);
  });

  it('clear() prevents stale callbacks and leaves no timers', () => {
    const check = vi.fn(() => []);
    const checker = createChecker(check);
    const cb = vi.fn();

    checker.request('abc', cb);
    expect(vi.getTimerCount()).toBe(1);

    checker.clear();
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(120);
    expect(cb).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });

  it('clear() also empties the cache', () => {
    const check = vi.fn(() => []);
    const checker = createChecker(check);

    checker.flush('text');
    expect(check).toHaveBeenCalledTimes(1);
    checker.clear();
    checker.flush('text');
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('a debounced request does not re-check cached text', () => {
    const check = vi.fn(() => []);
    const checker = createChecker(check);
    const cb = vi.fn();

    checker.flush('same');
    check.mockClear();
    checker.request('same', cb);
    vi.advanceTimersByTime(120);

    expect(cb).toHaveBeenCalledTimes(1);
    expect(check).not.toHaveBeenCalled();
  });

  it('does not throw when the raw check fails', () => {
    const checker = createChecker(() => {
      throw new Error('boom');
    });

    expect(() => checker.flush('anything')).not.toThrow();
    expect(checker.flush('anything').issues).toEqual([]);
  });

  it('keeps issues found before a cached prefix boundary (cross-boundary regression)', () => {
    // A repeated-word rule flags the FIRST "hello". After checking "hello ",
    // the fresh check of "hello hello" reports an issue that starts before the
    // unchanged prefix ends; it must not be discarded.
    const repeated = issue('repeated-word', 0, 5, 'hello');
    const check = vi.fn((text: string, _fromIndex: number): Issue[] =>
      text === 'hello ' ? [] : [repeated],
    );
    const checker = createChecker(check);

    expect(checker.flush('hello ').issues).toEqual([]);
    check.mockClear();

    expect(checker.flush('hello hello').issues).toEqual([repeated]);
  });

  it('drops a stale cached prefix issue when a fresh issue covers it', () => {
    // Simulates a whole-sentence rule: extending the text changes the issue's
    // end offset, so the cached [0,5) issue must not survive beside [0,14).
    const check = vi.fn((text: string, _fromIndex: number): Issue[] => [
      issue('difficult-sentence', 0, text.length, text),
    ]);
    const checker = createChecker(check);

    expect(checker.flush('hello').issues.map((i) => [i.start, i.end])).toEqual([[0, 5]]);

    const extended = 'hello and some more text';
    const result = checker.flush(extended);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]?.start).toBe(0);
    expect(result.issues[0]?.end).toBe(extended.length);
    expect(result.issues[0]?.original).toBe(extended);
  });

  it('prefers the fresh version of an overlapping issue', () => {
    const check = vi.fn((text: string, fromIndex: number): Issue[] => {
      const first: Issue = {
        ...issue('spelling', 0, 3, 'cat'),
        replacements: [{ value: fromIndex === 0 ? 'old' : 'new' }],
      };
      return fromIndex === 0
        ? [first]
        : [first, issue('spelling', text.length - 3, text.length, 'hat')];
    });
    const checker = createChecker(check);

    checker.flush('cat');
    const result = checker.flush('cat on the hat');
    expect(result.issues).toHaveLength(2);
    expect(result.issues[0]?.replacements).toEqual([{ value: 'new' }]);
    expect(result.issues.map((i) => i.original)).toEqual(['cat', 'hat']);
  });

  it('reproduces the shipped readability stale-prefix case', () => {
    const hard =
      'The promulgation of extraordinarily complicated administrative regulations invariably necessitates considerable deliberation';
    const extended =
      hard +
      ' and the cat sat on the mat and the dog ran and the birds sang and we walked home and it was fun and the sun was bright';

    expect(analyzeReadability(extended).issues).toHaveLength(1);
    const checker = createChecker((text) => analyzeReadability(text).issues);

    checker.flush(hard);
    const result = checker.flush(extended);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]?.start).toBe(0);
    expect(result.issues[0]?.end).toBe(extended.length);
  });

  it('invalidates cached entries when cacheKey() changes', () => {
    let version = 'dictionary-v1';
    const check = vi.fn((text: string): Issue[] =>
      version === 'dictionary-v1' && text === 'hello' ? [issue('spelling', 0, 5, 'hello')] : [],
    );
    const checker = createChecker(check, { cacheKey: () => version });

    expect(checker.flush('hello').issues).toHaveLength(1);
    expect(check).toHaveBeenCalledTimes(1);

    // Host adds a word to its dictionary: the epoch changes and the stale
    // spelling issue must not be served from the cache.
    version = 'dictionary-v2';
    expect(checker.flush('hello').issues).toEqual([]);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('does not confuse entries from different cacheKey() scopes', () => {
    const check = vi.fn((text: string): Issue[] => [issue('r', 0, text.length, text)]);
    let scope = 'a';
    const checker = createChecker(check, { cacheKey: () => scope });

    checker.flush('text');
    scope = 'b';
    // "text" is also a prefix of "textual" but belongs to a different scope,
    // so it must not be reused as an incremental prefix.
    const result = checker.flush('textual');
    expect(check).toHaveBeenCalledWith('textual', 0);
    expect(result.issues.map((i) => i.original)).toEqual(['textual']);
  });

  it('returns a detached, immutable result from flush() so callers cannot poison the cache', () => {
    const replacements: Replacement[] = [{ value: 'better' }];
    const raw = { ...issue('r', 0, 3, 'bad'), replacements };
    const checker = createChecker(() => [raw]);

    const first = checker.flush('bad');
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.issues)).toBe(true);
    expect(Object.isFrozen(first.issues[0])).toBe(true);
    expect(Object.isFrozen(first.issues[0]?.replacements)).toBe(true);
    // The raw checker keeps ownership of the objects it produced.
    expect(Object.isFrozen(raw)).toBe(false);

    expect(() => {
      (first.issues as Issue[]).length = 0;
    }).toThrow();
    expect(() => {
      first.issues[0]?.replacements.push({ value: 'mutated' });
    }).toThrow();

    const again = checker.flush('bad');
    expect(again).toBe(first);
    expect(again.issues).toHaveLength(1);
    expect(again.issues[0]?.ruleId).toBe('r');
    expect(again.issues[0]?.replacements).toEqual([{ value: 'better' }]);
    expect(replacements).toEqual([{ value: 'better' }]);
  });

  it('returns an immutable result through the request() callback', () => {
    const checker = createChecker(() => [
      { ...issue('r', 0, 3, 'bad'), replacements: [{ value: 'better' }] },
    ]);
    const cb = vi.fn();

    checker.request('bad', cb);
    vi.advanceTimersByTime(120);

    const delivered = cb.mock.calls[0]?.[0] as CheckResult;
    expect(Object.isFrozen(delivered.issues)).toBe(true);
    expect(() => {
      (delivered.issues as Issue[]).length = 0;
    }).toThrow();
    expect(checker.flush('bad').issues).toHaveLength(1);
  });
});
