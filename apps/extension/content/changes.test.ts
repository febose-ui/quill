import { describe, expect, it } from 'vitest';

import { changedWords } from './changes';

function applied(before: string, after: string): string | null {
  const changes = changedWords(before, after);
  if (!changes) return null;
  let text = before;
  for (const change of [...changes].reverse()) {
    expect(text.slice(change.start, change.end)).toBe(change.original);
    text = text.slice(0, change.start) + change.value + text.slice(change.end);
  }
  return text;
}

describe('changedWords', () => {
  it('names only the words that differ', () => {
    const before = 'We utilize the new plan in order to ship.\nIt is good.';
    expect(changedWords(before, 'We use the new plan to ship.\nIt is good.')).toEqual([
      { start: 3, end: 10, original: 'utilize', value: 'use' },
      expect.objectContaining({ value: '' }),
    ]);
  });

  it('puts added words beside a space rather than a letter', () => {
    expect(changedWords('the plan to ship', 'the plan in order to ship')).toEqual([
      { start: 8, end: 9, original: ' ', value: ' in order ' },
    ]);
  });

  it('gives nothing for equal texts, and null when lines come or go', () => {
    expect(changedWords('Same.', 'Same.')).toEqual([]);
    expect(changedWords('One. Two.', 'One.\nTwo.')).toBeNull();
    expect(changedWords('One.\n', 'One.\nTwo.')).toBeNull();
  });

  it('always turns the one text into the other', () => {
    const words = ['a', 'b', 'the', 'plan', 'ship', 'it.', 'on'];
    let seed = 7;
    const next = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    const line = (): string =>
      Array.from({ length: 1 + next(9) }, () => words[next(words.length)]).join(' ');
    for (let i = 0; i < 400; i += 1) {
      const before = `${line()}\n${line()}`;
      const after = `${line()}\n${line()}`;
      expect(applied(before, after)).toBe(after);
    }
  });
});
