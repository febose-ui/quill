import { describe, expect, it } from 'vitest';
import {
  HUMANIZE_DISCLAIMER,
  computeEditableMask,
  humanizeText,
  removeHedgeBoilerplate,
  rewriteConnectives,
  rewriteContractions,
  rewriteFillers,
} from './index';

const MIXED_TEXT =
  'Furthermore, it is important to note that we do not have a wide range of options.';

describe('humanizeText — conversion families', () => {
  it('replaces formal connectives (sentence-initial and mid-sentence) with case preserved', () => {
    const text =
      'Furthermore, this point stands. This is another; however, it matters. In conclusion, this concludes it.';
    const result = humanizeText(text);
    expect(result.text).toBe(
      'Also, this point stands. This is another; but, it matters. Overall, this concludes it.',
    );
    expect(result.changed).toBe(true);
    const change = result.changes.find((item) => item.id === 'formal-connectives');
    expect(change).toBeDefined();
    expect(change?.detail).toContain('"Furthermore,"');
    expect(change?.detail).toContain('"however,"');
    expect(change?.detail).toContain('"In conclusion,"');
  });

  it('removes stock hedges at a sentence start and after sentence punctuation', () => {
    const text =
      'It is important to note that this works. After the break. It should be noted that it changed. Needless to say, we tried. Arguably, this helps.';
    const result = humanizeText(text);
    expect(result.text).toBe('this works. After the break. it changed. we tried. this helps.');
    expect(result.changed).toBe(true);
    const change = result.changes.find((item) => item.id === 'hedge-boilerplate');
    expect(change?.detail).toContain('"It is important to note that"');
    expect(change?.detail).toContain('"Needless to say,"');
  });

  it('leaves a hedge in the middle of a clause intact', () => {
    const text = 'The authors argue it should be noted that this matters.';
    const result = humanizeText(text);
    expect(result.text).toBe(text);
    expect(result.changed).toBe(false);
    expect(result.changes).toEqual([]);
  });

  it('applies conversational contractions', () => {
    const text =
      'I am here. It is fine. We are ready. They are late. You are right. He does not know. She did not go. They are not sure. It is not working.';
    const result = humanizeText(text);
    expect(result.text).toBe(
      "I'm here. It's fine. We're ready. They're late. You're right. He doesn't know. She didn't go. They're not sure. It's not working.",
    );
    expect(result.changed).toBe(true);
    expect(result.changes.some((item) => item.id === 'contractions')).toBe(true);
  });

  it('trims wordy filler phrases', () => {
    const text =
      'In order to win, we tried. This happened due to the fact that it rained. At this point in time, we stop. We offer a wide range of options. It has the ability to change.';
    const result = humanizeText(text);
    expect(result.text).toBe(
      'To win, we tried. This happened because it rained. Now, we stop. We offer many options. It can change.',
    );
    expect(result.changed).toBe(true);
    expect(result.changes.some((item) => item.id === 'filler-words')).toBe(true);
  });

  it('applies every family in a fixed order with distinct change ids', () => {
    const result = humanizeText(MIXED_TEXT);
    expect(result.text).toBe("Also, we don't have many options.");
    expect(result.changed).toBe(true);
    expect(result.changes.map((item) => item.id)).toEqual([
      'formal-connectives',
      'hedge-boilerplate',
      'contractions',
      'filler-words',
    ]);
  });
});

describe('humanizeText — guardrails', () => {
  it('returns clean, already-human text unchanged with no changes', () => {
    const text =
      "Honestly, I don't think that'll work. I've tried it a couple of times and it's just not for me. Maybe we could grab a coffee instead.";
    const result = humanizeText(text);
    expect(result.text).toBe(text);
    expect(result.changed).toBe(false);
    expect(result.changes).toEqual([]);
  });

  it('returns empty and whitespace-only input untouched', () => {
    for (const text of ['', '   ', '\n\t  ', ' \r\n ']) {
      const result = humanizeText(text);
      expect(result.text).toBe(text);
      expect(result.changed).toBe(false);
      expect(result.changes).toEqual([]);
    }
  });

  it('does not rewrite code spans, URLs or quoted text', () => {
    const text =
      'Furthermore, use `in order to` when needed. ' +
      'Visit https://example.com/in-order-to/guide for details. ' +
      'He paused. "It is important to note that this works," she said.';
    const result = humanizeText(text);
    expect(result.text.startsWith('Also, ')).toBe(true);
    expect(result.text).toContain('`in order to`');
    expect(result.text).toContain('https://example.com/in-order-to/guide');
    expect(result.text).toContain('"It is important to note that this works,"');
  });

  it('preserves newlines', () => {
    const text =
      'Furthermore, this is one line.\nIt is important to note that this is two.\nWe are done.\n';
    const result = humanizeText(text);
    expect((result.text.match(/\n/g) ?? []).length).toBe((text.match(/\n/g) ?? []).length);
    expect(result.text.startsWith('Also,')).toBe(true);
    expect(result.text).toContain('\nthis is two.');
    expect(result.text).toContain("\nWe're done.");
  });

  it('is deterministic across repeated calls', () => {
    const a = humanizeText(MIXED_TEXT);
    const b = humanizeText(MIXED_TEXT);
    const c = humanizeText(MIXED_TEXT);
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(a.changes).not.toBe(b.changes);
  });

  it('does not mutate its input', () => {
    const input = MIXED_TEXT;
    const snapshot = input;
    humanizeText(input);
    expect(input).toBe(snapshot);
    expect(typeof input).toBe('string');
  });

  it('only lists changes when the text actually changed, with plain-English details', () => {
    expect(humanizeText("I don't need this, thanks.").changes).toEqual([]);
    const result = humanizeText(MIXED_TEXT);
    expect(result.changed).toBe(true);
    expect(result.changes.length).toBeGreaterThan(0);
    for (const change of result.changes) {
      expect(typeof change.id).toBe('string');
      expect(change.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(typeof change.label).toBe('string');
      expect(change.label.length).toBeGreaterThan(0);
      expect(typeof change.detail).toBe('string');
      expect(change.detail.length).toBeGreaterThan(0);
      expect(change.detail).toMatch(/"[^"]+"/);
    }
  });

  it('exposes the exact disclaimer', () => {
    expect(HUMANIZE_DISCLAIMER).toBe(
      'Rule-based rewrite — it cannot guarantee how a reader or detector will judge the text.',
    );
  });

  it('never emits NaN, Infinity or undefined', () => {
    const result = humanizeText(MIXED_TEXT.repeat(50));
    const serialised = JSON.stringify(result);
    expect(serialised).not.toMatch(/NaN|Infinity|undefined/);
    expect(typeof result.changed).toBe('boolean');
    expect(Array.isArray(result.changes)).toBe(true);
  });

  it('handles long input without throwing', () => {
    const long = `${MIXED_TEXT} `.repeat(2000);
    expect(() => humanizeText(long)).not.toThrow();
    const result = humanizeText(long);
    expect(result.changed).toBe(true);
    expect(typeof result.text).toBe('string');
    expect(result.text.length).toBeGreaterThan(0);
  });
});

describe('exported pure helpers', () => {
  it('computes an editable mask that protects code, URLs and quotes', () => {
    const text = 'x `in order to` y https://example.com z "Furthermore," w';
    const mask = computeEditableMask(text);
    expect(mask.length).toBe(text.length);
    expect(mask[0]).toBe(true);
    expect(mask[text.indexOf('in order to')]).toBe(false);
    expect(mask[text.indexOf('https://example.com')]).toBe(false);
    expect(mask[text.indexOf('Furthermore,')]).toBe(false);
  });

  it('runs individual families as pure functions', () => {
    expect(rewriteConnectives('Moreover, this stands.').text).toBe('Also, this stands.');
    expect(removeHedgeBoilerplate('Needless to say, this works.').text).toBe('this works.');
    expect(rewriteContractions('We are here.').text).toBe("We're here.");
    expect(rewriteFillers('in order to proceed').text).toBe('to proceed');
    expect(rewriteConnectives('Nothing to change.').change).toBeNull();
  });
});
