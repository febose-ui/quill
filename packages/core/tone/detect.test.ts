import type { ToneResult } from '@quill/core';
import { describe, expect, it } from 'vitest';
import { detectTone } from './index';

const ALL_LABELS: readonly ToneResult['label'][] = [
  'formal',
  'friendly',
  'confident',
  'hesitant',
  'neutral',
];

describe('detectTone', () => {
  it('returns neutral with zero confidence and no evidence for empty text', () => {
    expect(detectTone('')).toEqual({ label: 'neutral', confidence: 0, evidence: [] });
  });

  it('returns neutral with zero confidence for whitespace-only text', () => {
    for (const text of ['   ', '\n\t  ', ' \r\n ']) {
      expect(detectTone(text)).toEqual({ label: 'neutral', confidence: 0, evidence: [] });
    }
  });

  it('detects formal tone from formal connectives and punctuation', () => {
    const text =
      'Furthermore, the aforementioned policy is hereby adopted. Nevertheless, we proceeded accordingly; therefore it stands.';
    const result = detectTone(text);
    expect(result.label).toBe('formal');
    expect(result.evidence).toContain('Furthermore');
    expect(result.evidence).toContain('aforementioned');
    expect(result.evidence).toContain(';');
  });

  it('detects friendly tone from upbeat words and exclamation marks', () => {
    const text =
      'Thanks so much! I really appreciate your help, and I am so happy. Have a great day!';
    const result = detectTone(text);
    expect(result.label).toBe('friendly');
    expect(result.evidence).toContain('Thanks so much');
    expect(result.evidence).toContain('appreciate');
    expect(result.evidence).toContain('!');
  });

  it('detects confident tone from assertive vocabulary', () => {
    const text =
      'We are definitely confident that this will succeed, and I assure you we are committed.';
    const result = detectTone(text);
    expect(result.label).toBe('confident');
    expect(result.evidence).toContain('definitely');
    expect(result.evidence).toContain('confident');
    expect(result.evidence).toContain('committed');
  });

  it('detects hesitant tone from hedges and uncertainty phrases', () => {
    const text = "I think maybe we could possibly try it, but I'm not sure it will work.";
    const result = detectTone(text);
    expect(result.label).toBe('hesitant');
    expect(result.evidence).toContain('I think');
    expect(result.evidence).toContain('maybe');
    expect(result.evidence).toContain("I'm not sure");
  });

  it('returns neutral for ordinary text with no tonal markers', () => {
    const result = detectTone('The report was published in March. It contains twelve pages.');
    expect(result).toEqual({ label: 'neutral', confidence: 0, evidence: [] });
  });

  it('treats punctuation alone as evidence', () => {
    expect(detectTone('!!!').label).toBe('friendly');
    expect(detectTone('???').label).toBe('hesitant');
    expect(detectTone('A clause; another clause.').label).toBe('formal');
  });

  it('matches case-insensitively but records verbatim evidence from the input', () => {
    const text = 'THANKS SO MUCH for your help';
    const result = detectTone(text);
    expect(result.label).toBe('friendly');
    expect(result.evidence).toContain('THANKS SO MUCH');
    for (const item of result.evidence) {
      expect(text.includes(item)).toBe(true);
    }
  });

  it('only reports evidence that actually appears in the input', () => {
    const samples = [
      'Furthermore, we proceeded accordingly.',
      'This is absolutely wonderful, cheers!',
      'Perhaps we might possibly try it.',
      'I am confident we can guarantee delivery.',
    ];
    for (const text of samples) {
      for (const item of detectTone(text).evidence) {
        expect(typeof item).toBe('string');
        expect(text.includes(item)).toBe(true);
      }
    }
  });

  it('keeps the evidence list free of duplicates', () => {
    const result = detectTone('definitely, definitely, definitely, definitely');
    expect(result.label).toBe('confident');
    expect(new Set(result.evidence).size).toBe(result.evidence.length);
  });

  it('always returns a valid label and a confidence within [0, 1]', () => {
    const samples = [
      '',
      '...',
      '!!??',
      'Mr. Dr. etc.',
      'one\ntwo\nthree',
      'a.b.c.d',
      "don't can't won't",
      'definitely perhaps thanks therefore',
      'x'.repeat(500),
    ];
    for (const text of samples) {
      const result = detectTone(text);
      expect(ALL_LABELS).toContain(result.label);
      expect(Number.isFinite(result.confidence)).toBe(true);
      expect(result.confidence).toBeGreaterThanOrEqual(0);
      expect(result.confidence).toBeLessThanOrEqual(1);
      expect(Array.isArray(result.evidence)).toBe(true);
    }
  });

  it('clamps confidence to 1 for text with overwhelming evidence', () => {
    const result = detectTone('definitely confident guarantee undoubtedly '.repeat(50));
    expect(result.confidence).toBeLessThanOrEqual(1);
    expect(result.confidence).toBeGreaterThanOrEqual(0);
  });

  it('reports higher confidence when there is more supporting evidence', () => {
    const weak = detectTone('definitely');
    const strong = detectTone('definitely confident guarantee undoubtedly');
    expect(weak.label).toBe('confident');
    expect(strong.label).toBe('confident');
    expect(strong.confidence).toBeGreaterThan(weak.confidence);
  });

  it('does not throw on unusual input', () => {
    const samples = ['', '   ', '\u0000\u0001', '🙂🙂🙂', '---___===', 'a'.repeat(1000)];
    for (const text of samples) {
      expect(() => detectTone(text)).not.toThrow();
    }
  });
});
