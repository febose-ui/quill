import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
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
});
