import { describe, expect, it } from 'vitest';
import { analyzeReadability } from './analyze';
import { fleschKincaidGrade, fleschReadingEase, readabilityLevel } from './scores';
import { countSyllables, sentenceStats, splitSentences } from './stats';

describe('sentenceStats', () => {
  it('counts sentences, words and syllables', () => {
    expect(sentenceStats('The cat sat. The dog ran.')).toEqual({
      sentences: 2,
      words: 6,
      syllables: 6,
    });
  });

  it('treats one word with no terminator as one sentence', () => {
    const stats = sentenceStats('Hello');
    expect(stats.sentences).toBe(1);
    expect(stats.words).toBe(1);
    expect(stats.syllables).toBeGreaterThanOrEqual(1);
  });

  it('does not split on common abbreviations', () => {
    const text = 'Mr. Smith went to Washington. Dr. Jones stayed home.';
    expect(splitSentences(text)).toHaveLength(2);
    expect(sentenceStats(text).sentences).toBe(2);
  });

  it('handles newlines and blank lines as whitespace, not extra sentences', () => {
    const text = 'First line.\n\nSecond line.\nThird.';
    expect(splitSentences(text)).toHaveLength(3);
    expect(sentenceStats(text).sentences).toBe(3);
  });

  it('does not split on dotted initialisms', () => {
    // Regression for BUGS-core-algorithms 5.
    expect(splitSentences('The U.S.A. team won.')).toHaveLength(1);
    expect(splitSentences('He has a Ph.D. degree.')).toHaveLength(1);
    expect(splitSentences('The U.K. team won.')).toHaveLength(1);
    expect(sentenceStats('The U.S.A. team won.').sentences).toBe(1);
  });

  it('tokenizes accented and non-Latin text without fragmenting or dropping it', () => {
    // Regression for BUGS-core-algorithms 6.
    expect(sentenceStats('Café naïve résumé.')).toMatchObject({ words: 3, syllables: 7 });
    expect(sentenceStats('The café is nice.').words).toBe(4);
    const greek = sentenceStats('Ελληνικά κείμενο.');
    expect(greek.words).toBe(2);
    expect(greek.syllables).toBeGreaterThan(0);
    expect(sentenceStats('你好 世界').words).toBe(2);
  });

  it('returns zeroed stats for empty or whitespace-only input', () => {
    expect(sentenceStats('')).toEqual({ sentences: 0, words: 0, syllables: 0 });
    expect(sentenceStats('   \n\t  ')).toEqual({ sentences: 0, words: 0, syllables: 0 });
  });

  it('keeps absolute offsets that slice the original text', () => {
    const text = '  First one.   Second two!  ';
    for (const sentence of splitSentences(text)) {
      expect(text.slice(sentence.start, sentence.end)).toBe(sentence.text);
      expect(sentence.start).toBeGreaterThanOrEqual(0);
      expect(sentence.end).toBeLessThanOrEqual(text.length);
      expect(sentence.start).toBeLessThan(sentence.end);
    }
  });
});

describe('syllable counting', () => {
  it('handles common words and silent-e cases', () => {
    expect(countSyllables('the')).toBe(1);
    expect(countSyllables('make')).toBe(1);
    expect(countSyllables('table')).toBe(2);
    expect(countSyllables('little')).toBe(2);
    expect(countSyllables('people')).toBe(2);
    expect(countSyllables('Australian')).toBe(4);
    expect(countSyllables('')).toBe(0);
  });

  it('counts accented letters as the vowels they are', () => {
    expect(countSyllables('Café')).toBe(2);
    expect(countSyllables('naïve')).toBe(2);
    expect(countSyllables('résumé')).toBe(3);
    expect(countSyllables('piñata')).toBe(3);
    expect(countSyllables('jalapeño')).toBe(4);
    expect(countSyllables('déjà')).toBe(2);
    expect(countSyllables('crêpe')).toBe(1);
    expect(countSyllables('fiancée')).toBe(3);
    expect(sentenceStats('The café serves a piñata.')).toMatchObject({ words: 5, syllables: 8 });
  });

  it('handles contractions', () => {
    expect(countSyllables("can't")).toBe(2);
    expect(countSyllables("it's")).toBe(2);
  });

  it('keeps ordinary silent-e words at one syllable', () => {
    expect(countSyllables('make')).toBe(1);
    expect(countSyllables('hope')).toBe(1);
    expect(countSyllables('use')).toBe(1);
  });

  it('does not count the silent-e of a root twice when a suffix is added', () => {
    // Regression: the trailing "e" is no longer the last letter once "-s"
    // (or "-es") is attached, but it is still silent. These all stayed at two
    // syllables under the old last-letter-only guard and inflated Flesch
    // syllables/words. See docs/REVIEW-core.md finding 3.
    for (const word of ['makes', 'takes', 'gives', 'moves', 'uses', 'hopes']) {
      expect(countSyllables(word), word).toBe(1);
    }
  });

  it('keeps the e pronounced after a sibilant', () => {
    for (const word of ['boxes', 'watches', 'wishes', 'quizzes']) {
      expect(countSyllables(word), word).toBe(2);
    }
  });

  it('counts suffixed silent-e words correctly inside sentenceStats', () => {
    const stats = sentenceStats('She makes tea and hopes he takes it.');
    expect(stats.words).toBe(8);
    // she(1) makes(1) tea(1) and(1) hopes(1) he(1) takes(1) it(1) = 8
    expect(stats.syllables).toBe(8);
  });

  it('still applies the -le / -ee exceptions for suffixed-looking endings', () => {
    expect(countSyllables('table')).toBe(2);
    expect(countSyllables('little')).toBe(2);
    expect(countSyllables('people')).toBe(2);
    expect(countSyllables('coffee')).toBe(2);
  });
});

describe('Flesch scores', () => {
  // The reference sentence used by the Flesch-Kincaid worked example:
  // 1 sentence, 13 words, 25 syllables.
  const reference =
    'The Australian platypus is seemingly a hybrid of a mammal and reptilian creature.';

  it('matches the published Flesch Reading Ease within +/-1', () => {
    expect(sentenceStats(reference)).toEqual({
      sentences: 1,
      words: 13,
      syllables: 25,
    });
    // 206.835 - 1.015 * (13/1) - 84.6 * (25/13) ~= 30.95
    expect(Math.abs(fleschReadingEase(reference) - 30.95)).toBeLessThanOrEqual(1);
  });

  it('matches the published Flesch-Kincaid grade within +/-1', () => {
    // 0.39 * 13 + 11.8 * (25/13) - 15.59 ~= 12.17
    expect(Math.abs(fleschKincaidGrade(reference) - 12.17)).toBeLessThanOrEqual(1);
  });

  it('produces finite numbers for awkward input', () => {
    const inputs = [
      '',
      '   ',
      'word',
      '...',
      'Mr. Dr. etc.',
      'line one\nline two\nline three',
      '!!! ??? ...',
      'a.b.c.d',
      "don't can't won't",
    ];
    for (const input of inputs) {
      const stats = sentenceStats(input);
      for (const value of [stats.sentences, stats.words, stats.syllables]) {
        expect(Number.isFinite(value)).toBe(true);
      }
      for (const score of [fleschReadingEase(input), fleschKincaidGrade(input)]) {
        expect(Number.isFinite(score)).toBe(true);
      }
    }
  });

  it('maps scores onto friendly bands', () => {
    expect(readabilityLevel(95)).toBe('very-easy');
    expect(readabilityLevel(75)).toBe('fairly-easy');
    expect(readabilityLevel(55)).toBe('fairly-difficult');
    expect(readabilityLevel(10)).toBe('very-difficult');
  });
});

describe('analyzeReadability', () => {
  it('returns overall scores and no issues for empty input', () => {
    const result = analyzeReadability('');
    expect(result.fleschReadingEase).toBe(0);
    expect(result.fleschKincaidGrade).toBe(0);
    expect(result.issues).toEqual([]);
    expect(result.level).toBe('very-difficult');
  });

  it('emits no issues for easy text', () => {
    const result = analyzeReadability('The cat sat on the mat. The dog ran in the sun.');
    expect(result.issues).toEqual([]);
  });

  it('emits readability issues with valid offsets for hard text', () => {
    const hard =
      'The extraordinarily complicated and incomprehensible bureaucratic administrative procedures invariably frustrate conscientious individuals attempting to navigate labyrinthine governmental regulations.';
    const result = analyzeReadability(hard);
    expect(result.issues.length).toBeGreaterThan(0);

    for (const issue of result.issues) {
      expect(issue.category).toBe('readability');
      expect(issue.ruleId).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
      expect(issue.start).toBeGreaterThanOrEqual(0);
      expect(issue.end).toBeLessThanOrEqual(hard.length);
      expect(issue.start).toBeLessThan(issue.end);
      expect(issue.original).toBe(hard.slice(issue.start, issue.end));
      expect(issue.replacements).toEqual([]);
    }
  });

  it('reports the aggregate fields in the result', () => {
    const text = 'Short sentence. Another one here.';
    const result = analyzeReadability(text);
    expect(result.sentences).toBe(sentenceStats(text).sentences);
    expect(result.words).toBe(sentenceStats(text).words);
    expect(result.syllables).toBe(sentenceStats(text).syllables);
    expect(result.fleschReadingEase).toBe(fleschReadingEase(text));
    expect(result.fleschKincaidGrade).toBe(fleschKincaidGrade(text));
    expect(Number.isFinite(result.fleschReadingEase)).toBe(true);
    expect(Number.isFinite(result.fleschKincaidGrade)).toBe(true);
  });
});
