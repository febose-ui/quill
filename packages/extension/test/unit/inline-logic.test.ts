import { describe, expect, it } from 'vitest';
import type { Suggestion } from '../../src/shared/contract';
import {
  BADGE_COLORS,
  badgeView,
  countByCategory,
  dismissKey,
  ellipsize,
  FAST_DELAY,
  feedbackFingerprint,
  filterSuggestions,
  firstBelow,
  hitTest,
  intersect,
  isSingleWord,
  mergeFast,
  mergeFull,
  nextRetry,
  OFFLINE_TIP,
  placeCard,
  rebase,
  rectKey,
  sameSuggestions,
  visibleTextRange,
} from '../../src/content/inline/logic';

function sug(text: string, original: string, over: Partial<Suggestion> = {}, from = 0): Suggestion {
  const start = text.indexOf(original, from);
  if (start < 0) throw new Error(`"${original}" not in text`);
  return {
    id: `${original}@${start}`,
    start,
    end: start + original.length,
    original,
    replacements: ['x'],
    category: 'correctness',
    title: 'Spelling',
    message: 'm',
    source: 'rules',
    ...over,
  };
}

const TEXT = 'I recieve teh letter. This is very good.';

describe('dismissKey', () => {
  it('is the same for the same issue at another offset or id', () => {
    const a = sug(TEXT, 'teh');
    const moved: Suggestion = { ...a, id: 'other', start: 99, end: 102 };
    expect(dismissKey(a)).toBe(dismissKey(moved));
  });
  it('differs by title and by original', () => {
    const a = sug(TEXT, 'teh');
    expect(dismissKey(a)).not.toBe(dismissKey({ ...a, title: 'Capitalisation' }));
    expect(dismissKey(a)).not.toBe(dismissKey({ ...a, original: 'Teh' }));
  });
});

describe('filterSuggestions', () => {
  const list = [
    sug(TEXT, 'very good', { category: 'engagement', title: 'Bland phrase' }),
    sug(TEXT, 'teh'),
    sug(TEXT, 'recieve'),
  ];

  it('sorts by position and keeps valid ones', () => {
    const out = filterSuggestions(list, TEXT, { dictionary: [], dismissed: new Set() });
    expect(out.map((s) => s.original)).toEqual(['recieve', 'teh', 'very good']);
  });
  it('drops dictionary words case-insensitively', () => {
    const out = filterSuggestions(list, TEXT, { dictionary: ['  RECIEVE '], dismissed: new Set() });
    expect(out.map((s) => s.original)).toEqual(['teh', 'very good']);
  });
  it('drops dismissed issues (also new occurrences after a recheck)', () => {
    const dismissed = new Set([dismissKey(list[1])]);
    const recheck = [...list, { ...sug(TEXT, 'teh'), id: 'fresh-id' }];
    const out = filterSuggestions(recheck, TEXT, { dictionary: [], dismissed });
    expect(out.map((s) => s.original)).toEqual(['recieve', 'very good']);
  });
  it('drops suggestions that no longer match the text, and exact duplicates', () => {
    const stale = { ...sug(TEXT, 'teh'), start: 0, end: 3 };
    const dup = { ...sug(TEXT, 'recieve'), id: 'dup' };
    const out = filterSuggestions([...list, stale, dup], TEXT, {
      dictionary: [],
      dismissed: new Set(),
    });
    expect(out).toHaveLength(3);
  });
});

describe('mergeFull / mergeFast', () => {
  const rulesOld = [sug(TEXT, 'teh')];
  const ai = sug(TEXT, 'This is very good.', {
    id: 'long',
    source: 'ai',
    category: 'clarity',
    title: 'Long sentence',
    replacements: [],
  });

  it('a full check for current-or-newer text replaces everything', () => {
    const incoming = [sug(TEXT, 'recieve'), ai];
    const r = mergeFull([...rulesOld], incoming, 5, 3);
    expect(r.rulesVersion).toBe(5);
    expect(r.suggestions.map((s) => s.id)).toEqual(['recieve@2', 'long']);
  });

  it('an older full check keeps the newer rules and only adds its AI suggestions', () => {
    const current = [sug(TEXT, 'recieve')]; // rules from a fast check for version 7
    const r = mergeFull(current, [sug(TEXT, 'teh'), ai], 6, 7);
    expect(r.rulesVersion).toBe(7);
    expect(r.suggestions.map((s) => s.id)).toEqual(['recieve@2', 'long']);
  });

  it('a fast check replaces rules but keeps the AI ones', () => {
    const r = mergeFast([...rulesOld, ai], [sug(TEXT, 'recieve')], 4, 3)!;
    expect(r.rulesVersion).toBe(4);
    expect(r.suggestions.map((s) => s.id).sort()).toEqual(['long', 'recieve@2']);
  });

  it('a fast check older than the applied rules is ignored', () => {
    expect(mergeFast(rulesOld, [], 2, 3)).toBeNull();
  });

  it('does not duplicate an AI suggestion the fast check also returned', () => {
    const r = mergeFast([ai], [ai], 1, 0)!;
    expect(r.suggestions).toHaveLength(1);
  });
});

describe('rebase (stale responses)', () => {
  it('shifts suggestions past an edit in front of them', () => {
    const old = 'Say teh word';
    const now = 'Ok. Say teh word';
    const [s] = rebase([sug(old, 'teh')], old, now);
    expect(now.slice(s.start, s.end)).toBe('teh');
    expect(s.start).toBe(8);
  });
  it('drops suggestions the edit touched', () => {
    const old = 'Say teh word';
    expect(rebase([sug(old, 'teh')], old, 'Say tehx word')).toEqual([]);
  });
  it('is the identity when the text did not change', () => {
    const list = [sug(TEXT, 'teh')];
    expect(rebase(list, TEXT, TEXT)).toBe(list);
  });
});

describe('hitTest', () => {
  const word = { item: 'word', rects: [{ x: 10, y: 10, w: 30, h: 16 }], span: 4 };
  const sentence = {
    item: 'sentence',
    rects: [
      { x: 0, y: 10, w: 200, h: 16 },
      { x: 0, y: 30, w: 90, h: 16 },
    ],
    span: 60,
  };

  it('finds the rect under the point, including the underline area just below it', () => {
    expect(hitTest([word], 20, 15)?.item).toBe('word');
    expect(hitTest([word], 20, 29)?.item).toBe('word'); // 3px below the text box
    expect(hitTest([word], 20, 32)).toBeNull();
    expect(hitTest([word], 50, 15)).toBeNull();
  });
  it('prefers the narrowest suggestion when they overlap', () => {
    expect(hitTest([sentence, word], 20, 15)?.item).toBe('word');
    expect(hitTest([sentence, word], 100, 15)?.item).toBe('sentence');
  });
  it('returns the hit line fragment of a wrapped suggestion', () => {
    expect(hitTest([sentence], 50, 35)?.rect).toEqual({ x: 0, y: 30, w: 90, h: 16 });
  });
});

describe('geometry helpers', () => {
  it('intersect clamps to an empty box', () => {
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toEqual({
      x: 5,
      y: 5,
      w: 5,
      h: 5,
    });
    expect(intersect({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 5, h: 5 }).w).toBe(0);
  });

  it('placeCard puts the card below the word, flips above near the viewport bottom, clamps horizontally', () => {
    const vp = { w: 1000, h: 800 };
    const size = { w: 300, h: 180 };
    expect(placeCard({ x: 100, y: 100, w: 40, h: 18 }, size, vp)).toEqual({
      x: 88,
      y: 124,
      above: false,
    });
    const low = placeCard({ x: 100, y: 700, w: 40, h: 18 }, size, vp);
    expect(low.above).toBe(true);
    expect(low.y).toBe(700 - 6 - 180);
    expect(placeCard({ x: 950, y: 100, w: 40, h: 18 }, size, vp).x).toBe(1000 - 8 - 300);
  });

  it('rectKey changes when a suggestion moves', () => {
    const s = sug(TEXT, 'teh');
    expect(rectKey(s)).not.toBe(rectKey({ ...s, start: s.start + 1, end: s.end + 1 }));
  });

  it('sameSuggestions compares ids and offsets', () => {
    const a = [sug(TEXT, 'teh')];
    expect(sameSuggestions(a, [{ ...a[0] }])).toBe(true);
    expect(sameSuggestions(a, [{ ...a[0], start: 1 }])).toBe(false);
    expect(sameSuggestions(a, [])).toBe(false);
  });
});

describe('badgeView', () => {
  const red = sug(TEXT, 'teh');
  const green = sug(TEXT, 'very good', { category: 'engagement' });

  it('counts with the colour of the worst category', () => {
    const v = badgeView('ok', [green, red], true);
    expect(v).toMatchObject({
      kind: 'count',
      count: 2,
      category: 'correctness',
      color: '#c8302f',
      busy: false,
    });
    expect(badgeView('ok', [green], true).color).toBe('#157a55');
  });
  it('keeps the count while re-checking, with the busy ring', () => {
    expect(badgeView('checking', [red], true)).toMatchObject({ kind: 'count', busy: true });
    expect(badgeView('checking', [], false)).toMatchObject({ kind: 'checking', busy: true });
  });
  it('shows a check when clean after a check, idle before', () => {
    expect(badgeView('ok', [], true).kind).toBe('clean');
    expect(badgeView('idle', [], false).kind).toBe('idle');
  });
  it('offline wins and carries the help tooltip', () => {
    expect(badgeView('offline', [red], true)).toMatchObject({
      kind: 'offline',
      count: 0,
      tip: OFFLINE_TIP,
    });
  });
  it('errors without results show the error', () => {
    expect(badgeView('error', [], true, 'HTTP 500')).toMatchObject({ kind: 'error' });
    expect(badgeView('error', [], true, 'HTTP 500').tip).toContain('HTTP 500');
    expect(badgeView('error', [red], true).kind).toBe('count');
  });
});

describe('small helpers', () => {
  it('isSingleWord', () => {
    expect(isSingleWord('recieve')).toBe(true);
    expect(isSingleWord('O’Neill')).toBe(true);
    expect(isSingleWord('café')).toBe(true);
    expect(isSingleWord('very good')).toBe(false);
    expect(isSingleWord('123')).toBe(false);
    expect(isSingleWord('teh,')).toBe(false);
  });
  it('countByCategory', () => {
    expect(
      countByCategory([{ category: 'clarity' }, { category: 'clarity' }, { category: 'delivery' }]),
    ).toEqual({ correctness: 0, clarity: 2, engagement: 0, delivery: 1 });
  });
  it('nextRetry backs off up to two minutes', () => {
    expect(nextRetry(15000)).toBe(30000);
    expect(nextRetry(100000)).toBe(120000);
  });
  it('ellipsize', () => {
    expect(ellipsize('short')).toBe('short');
    expect(ellipsize('a '.repeat(60), 10)).toHaveLength(10);
  });
  it('feedbackFingerprint is stable across case and matches the engine', () => {
    const a = feedbackFingerprint({ original: 'Utilize', title: ' Wordy phrase ' });
    const b = feedbackFingerprint({ original: 'utilize', title: 'Wordy phrase' });
    expect(a).toBe(b);
    expect(a).toContain('\u0000');
    expect(a).not.toContain('Utilize');
  });
  it('fast underline debounce leaves room for a sub-150ms pause-to-underline budget', () => {
    // 70ms debounce + a warm /check/fast (~40-60ms) + one paint (17ms).
    expect(FAST_DELAY).toBeLessThanOrEqual(80);
    expect(FAST_DELAY + 60 + 17).toBeLessThan(150);
  });
  it('firstBelow finds the first item in view and looks past items without a box', () => {
    const at = (y: number) => ({ x: 0, y, w: 10, h: 10 });
    const items = [at(0), undefined, at(20), at(40), undefined, undefined, at(60)];
    const find = (y: number) => items[firstBelow(items, (b) => b, y)];
    expect(find(-50)).toEqual(at(0));
    expect(firstBelow(items, (b) => b, 25)).toBeLessThanOrEqual(2);
    expect(firstBelow(items, (b) => b, 25)).toBeGreaterThan(0);
    expect(firstBelow(items, (b) => b, 55)).toBeGreaterThan(3);
    expect(firstBelow(items, (b) => b, 65)).toBeLessThanOrEqual(6);
    expect(firstBelow(items, (b) => b, 500)).toBe(items.length);
    expect(firstBelow([], () => undefined, 5)).toBe(0);
  });
  it('visibleTextRange narrows the hint to the scrolled viewport', () => {
    const atTop = visibleTextRange({
      textLength: 10000,
      scrollTop: 0,
      clientHeight: 400,
      lineHeight: 20,
      charsPerLine: 80,
    });
    expect(atTop).toEqual({ start: 0, end: 1680 });
    const scrolled = visibleTextRange({
      textLength: 10000,
      scrollTop: 2000,
      clientHeight: 400,
      lineHeight: 20,
      charsPerLine: 80,
    });
    expect(scrolled!.start).toBe(7920);
    expect(scrolled!.end).toBe(9680);
    // Short documents are clamped to their length.
    expect(
      visibleTextRange({
        textLength: 100,
        scrollTop: 0,
        clientHeight: 400,
        lineHeight: 20,
        charsPerLine: 80,
      }),
    ).toEqual({ start: 0, end: 100 });
    // Missing geometry yields no hint.
    expect(
      visibleTextRange({
        textLength: 100,
        scrollTop: 0,
        clientHeight: 0,
        lineHeight: 20,
        charsPerLine: 80,
      }),
    ).toBeNull();
  });
});

it('badge colours keep white text and icons at 4.5:1 or better', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
  };
  for (const [name, color] of Object.entries(BADGE_COLORS)) {
    expect((lum('#ffffff') + 0.05) / (lum(color) + 0.05), name).toBeGreaterThanOrEqual(4.5);
  }
});
