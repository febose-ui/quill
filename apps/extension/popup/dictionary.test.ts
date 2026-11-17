import { describe, expect, it } from 'vitest';
import {
  MAX_IMPORT_WORDS,
  mergeDictionaryWords,
  parseDictionaryText,
  serializeDictionary,
} from './dictionary';

describe('parseDictionaryText', () => {
  it('accepts newlines, commas, semicolons and spaces, normalising and de-duplicating', () => {
    expect(parseDictionaryText('Colour,\nTHEATRE; colour  organise\n\n')).toEqual([
      'colour',
      'theatre',
      'organise',
    ]);
  });

  it('drops blanks, oversized tokens and preserves first-seen order', () => {
    const long = 'x'.repeat(65);
    expect(parseDictionaryText(`   ,,\n${long}\nbeta\nalpha\nbeta`)).toEqual(['beta', 'alpha']);
  });

  it('caps very large imports', () => {
    const words = Array.from({ length: MAX_IMPORT_WORDS + 25 }, (_, i) => `w${i}`);
    expect(parseDictionaryText(words.join('\n'))).toHaveLength(MAX_IMPORT_WORDS);
  });

  it('returns nothing for empty input', () => {
    expect(parseDictionaryText('')).toEqual([]);
  });
});

describe('mergeDictionaryWords', () => {
  it('merges without case-sensitive or exact duplicates', () => {
    expect(mergeDictionaryWords(['colour'], ['colour', 'THEATRE', 'theatre', 'organise'])).toEqual([
      'colour',
      'theatre',
      'organise',
    ]);
  });
});

describe('serializeDictionary', () => {
  it('writes a sorted, newline-delimited snapshot with a trailing newline', () => {
    expect(serializeDictionary(['theatre', 'colour', 'colour'])).toBe('colour\ntheatre\n');
  });

  it('writes an empty string for an empty dictionary', () => {
    expect(serializeDictionary([])).toBe('');
  });
});
