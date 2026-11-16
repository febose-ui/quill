import { describe, expect, it } from 'vitest';
import { sentenceRanges, wordCount } from './util';

describe('sentenceRanges', () => {
  it('does not split after a title abbreviation', () => {
    // Canonical behaviour shared with readability/splitSentences (BUGS... 8).
    const text = 'Mr. Smith went home.';
    expect(sentenceRanges(text)).toEqual([{ start: 0, end: text.length }]);
  });

  it('does not split after dotted initialisms', () => {
    for (const text of [
      'The U.S.A. team won.',
      'He has a Ph.D. degree.',
      'The U.K. team won.',
    ]) {
      expect(sentenceRanges(text), text).toHaveLength(1);
    }
  });

  it('still splits on real terminators', () => {
    const text = 'First one. Second two! Third three?';
    expect(sentenceRanges(text)).toHaveLength(3);
  });

  it('keeps ranges that slice the original text without surrounding whitespace', () => {
    const text = '  First one.   Second two!  ';
    for (const range of sentenceRanges(text)) {
      expect(text.slice(range.start, range.end)).toBe(text.slice(range.start, range.end).trim());
      expect(range.start).toBeLessThan(range.end);
    }
  });
});

describe('wordCount', () => {
  it('counts contractions, hyphens and decimals as a single word', () => {
    // Regression for BUGS-core-algorithms 7.
    expect(wordCount("don't")).toBe(1);
    expect(wordCount('state-of-the-art')).toBe(1);
    expect(wordCount('3.14')).toBe(1);
    expect(wordCount('A sentence of sixteen don\'t words here now ok.')).toBe(9);
  });

  it('does not inflate the long-sentence count for contractions', () => {
    const sentence = `A sentence of 16 × "don't".`;
    // 16 words plus "A", "sentence", "of" -> well under the 30-word threshold.
    expect(wordCount(sentence)).toBeLessThan(30);
  });

  it('is Unicode aware', () => {
    expect(wordCount('Café naïve résumé.')).toBe(3);
    expect(wordCount('你好 世界')).toBe(2);
  });
});
