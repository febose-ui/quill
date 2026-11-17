import { describe, expect, it } from 'vitest';
import type { Issue } from '@quill/core';
import { sampleGoals, sampleInsights, sampleIssues } from './fixtures';
import {
  applyIssueFixes,
  applyStyle,
  createSmartRewriteProvider,
  REWRITE_NO_CHANGE,
} from './smartRewriteProvider';

function sample(index: number): Issue {
  const value = sampleIssues[index];
  if (!value) throw new Error(`Missing fixture at ${index}`);
  return value;
}

function providerFor(issues: Issue[] = sampleIssues) {
  return createSmartRewriteProvider({
    getContext: () => ({ issues, insights: sampleInsights, goals: sampleGoals }),
  });
}

const TEXT = 'the the recieve';

describe('applyIssueFixes', () => {
  it('only changes slices whose offsets match the current text', async () => {
    const result = await providerFor().rewrite(TEXT, 'concise');
    // Only the first fixture issue has offsets/slice that match TEXT; the
    // others are stale and must be skipped rather than corrupting the text.
    expect(result).toBe('the recieve');
  });

  it('fixes issues whose offsets match the current text, right to left', () => {
    const text = 'the the recieve';
    const issues: Issue[] = [
      {
        ...sample(0),
        start: 0,
        end: 7,
        original: 'the the',
        replacements: [{ value: 'the' }],
      },
      {
        ...sample(1),
        start: 8,
        end: 15,
        original: 'recieve',
        replacements: [{ value: 'receive' }],
      },
    ];
    expect(applyIssueFixes(text, issues)).toBe('the receive');
  });

  it('skips stale and overlapping issues', () => {
    const text = 'the the';
    const stale: Issue = { ...sample(0), start: 0, end: 7, original: 'different' };
    expect(applyIssueFixes(text, [stale])).toBe(text);

    const wide: Issue = {
      ...sample(0),
      start: 0,
      end: 7,
      original: 'the the',
      replacements: [{ value: 'x' }],
    };
    const inside: Issue = {
      ...sample(1),
      start: 4,
      end: 7,
      original: 'the',
      replacements: [{ value: 'y' }],
    };
    // Right-to-left application means the narrower, later fix wins; the wider
    // overlapping one is skipped rather than double-applying.
    expect(applyIssueFixes(text, [wide, inside])).toBe('the y');
  });
});

describe('applyStyle', () => {
  it('removes filler phrases for concise', () => {
    expect(applyStyle('In order to win, we must try.', 'concise')).toBe('To win, we must try.');
  });

  it('expands contractions for formal', () => {
    expect(applyStyle("Don't can't it's", 'formal')).toBe('Do not cannot it is');
  });

  it('leaves text unchanged for unknown and friendly styles', () => {
    expect(applyStyle('Hello there.', 'friendly')).toBe('Hello there.');
    expect(applyStyle('Hello there.', 'mystery')).toBe('Hello there.');
  });
});

describe('createSmartRewriteProvider', () => {
  it('uses current issues at call time', async () => {
    let issues: Issue[] = [];
    const provider = createSmartRewriteProvider({
      getContext: () => ({ issues, insights: sampleInsights, goals: sampleGoals }),
    });
    expect(await provider.rewrite('the the', 'concise')).toBe('the the');

    issues = [
      {
        ...sample(0),
        start: 0,
        end: 7,
        original: 'the the',
        replacements: [{ value: 'the' }],
      },
    ];
    expect(await provider.rewrite('the the', 'concise')).toBe('the');
  });

  it('describes the locally detected tone with confidence and evidence', async () => {
    const result = await providerFor().tone('anything');
    expect(result).toContain('Friendly');
    expect(result).toContain('80%');
    expect(result).toContain('thanks');
  });

  it('reports a waiting tone before insights arrive', async () => {
    const provider = createSmartRewriteProvider({
      getContext: () => ({ issues: [], insights: null, goals: sampleGoals }),
    });
    expect(await provider.tone('hello')).toContain('after a check');
  });

  it('exposes the no-change message for callers', () => {
    expect(REWRITE_NO_CHANGE).toContain('No changes');
  });
});
