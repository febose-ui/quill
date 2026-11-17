import type { AiWritingResult } from '@quill/core';
import { describe, expect, it } from 'vitest';
import {
  AI_WRITING_DISCLAIMER,
  classifyLikelihood,
  clamp01,
  clampWeight,
  collectAiWritingEvidence,
  detectAiWriting,
  findPhraseMatches,
  splitSentences,
  tokenizeWords,
} from './index';

/** Deliberately plain, conversational, first-person prose. */
const INFORMAL_TEXT =
  "Honestly, I don't think that'll work. I've tried it a couple of times and it's just not for me, you know? Maybe we could grab a coffee instead lol. Anyway, let me know what you think!";

/** Deliberately essay-like: named connectives, hedges, even sentence rhythm. */
const FORMULAIC_TEXT =
  'In conclusion, it is important to note that education plays a pivotal role in modern society. ' +
  'Furthermore, technology has fundamentally transformed the way we learn and communicate. ' +
  'Moreover, we must consider the various factors that contribute to this ongoing phenomenon. ' +
  'Additionally, it should be noted that these developments will continue to shape our future.';

const LABELS: readonly AiWritingResult['label'][] = ['low', 'medium', 'high'];

describe('detectAiWriting — finite short-circuit', () => {
  it('returns low / zero / empty evidence for empty and whitespace-only text', () => {
    for (const text of ['', '   ', '\n\t  ', ' \r\n ']) {
      const result = detectAiWriting(text);
      expect(result.label).toBe('low');
      expect(result.likelihood).toBe(0);
      expect(result.evidence).toEqual([]);
      expect(Number.isFinite(result.likelihood)).toBe(true);
    }
  });

  it('returns low / zero / empty evidence for text shorter than 20 words', () => {
    const text = 'A short note that ends here.';
    expect(tokenizeWords(text).length).toBeLessThan(20);
    expect(detectAiWriting(text)).toEqual({
      label: 'low',
      likelihood: 0,
      evidence: [],
      summary: detectAiWriting(text).summary,
      disclaimer: AI_WRITING_DISCLAIMER,
    });
  });
});

describe('detectAiWriting — label behaviour', () => {
  it('rates clean human-like informal text as low', () => {
    const result = detectAiWriting(INFORMAL_TEXT);
    expect(result.label).toBe('low');
    expect(result.likelihood).toBeLessThan(0.35);
    expect(result.disclaimer).toBe(AI_WRITING_DISCLAIMER);
  });

  it('rates formulaic essay-like text as medium or high with a named marker', () => {
    const result = detectAiWriting(FORMULAIC_TEXT);
    expect(LABELS).toContain(result.label);
    expect(['medium', 'high']).toContain(result.label);
    expect(result.likelihood).toBeGreaterThanOrEqual(0.35);
    expect(result.evidence.length).toBeGreaterThan(0);
    expect(result.evidence.some((item) => item.detail.includes('Furthermore'))).toBe(true);
    expect(result.evidence.some((item) => item.id === 'formulaic-discourse-markers')).toBe(true);
  });

  it('scores heavier formulaic text above lighter informal text', () => {
    const formal = detectAiWriting(FORMULAIC_TEXT).likelihood;
    const informal = detectAiWriting(INFORMAL_TEXT).likelihood;
    expect(formal).toBeGreaterThan(informal);
  });

  it('keeps the label consistent with the likelihood thresholds', () => {
    const samples = [INFORMAL_TEXT, FORMULAIC_TEXT, FORMULAIC_TEXT + ' ' + INFORMAL_TEXT];
    for (const text of samples) {
      const { label, likelihood } = detectAiWriting(text);
      if (likelihood < 0.35) expect(label).toBe('low');
      else if (likelihood < 0.65) expect(label).toBe('medium');
      else expect(label).toBe('high');
    }
  });
});

describe('detectAiWriting — evidence integrity', () => {
  it('returns only finite weights in [-1, 1] with plain-English fields', () => {
    for (const text of [FORMULAIC_TEXT, INFORMAL_TEXT]) {
      for (const item of detectAiWriting(text).evidence) {
        expect(Number.isFinite(item.weight)).toBe(true);
        expect(item.weight).toBeGreaterThanOrEqual(-1);
        expect(item.weight).toBeLessThanOrEqual(1);
        expect(typeof item.id).toBe('string');
        expect(typeof item.label).toBe('string');
        expect(typeof item.detail).toBe('string');
        expect(item.detail.length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps evidence details verbatim from the collected signals', () => {
    const collected = collectAiWritingEvidence(FORMULAIC_TEXT);
    const result = detectAiWriting(FORMULAIC_TEXT);
    expect(result.evidence).toEqual(collected);
    for (const item of collected) {
      expect(result.evidence.some((other) => other.detail === item.detail)).toBe(true);
    }
    // The named marker found in the input is quoted verbatim in the detail.
    expect(FORMULAIC_TEXT.includes('Furthermore')).toBe(true);
    const marker = result.evidence.find((item) => item.id === 'formulaic-discourse-markers');
    expect(marker?.detail.includes('"Furthermore"')).toBe(true);
  });

  it('uses stable, unique signal ids', () => {
    const result = detectAiWriting(FORMULAIC_TEXT + ' ' + INFORMAL_TEXT);
    const ids = result.evidence.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
  });
});

describe('detectAiWriting — robustness and determinism', () => {
  it('always returns a finite likelihood in [0, 1] for unusual inputs', () => {
    const samples = [
      '',
      '...',
      '🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂🙂',
      '\u0000\u0001\u0002',
      'a'.repeat(2000),
      'The report. The result. The reason. The answer. The end. '.repeat(20),
      'one two three four five six seven eight nine ten eleven twelve',
      'Furthermore, moreover, in conclusion. Additionally, nevertheless.',
      '!!! ??? --- ___ ==='.repeat(40),
      `${FORMULAIC_TEXT} ${INFORMAL_TEXT}`.repeat(5),
    ];
    for (const text of samples) {
      const result = detectAiWriting(text);
      expect(LABELS).toContain(result.label);
      expect(Number.isFinite(result.likelihood)).toBe(true);
      expect(result.likelihood).toBeGreaterThanOrEqual(0);
      expect(result.likelihood).toBeLessThanOrEqual(1);
      expect(Array.isArray(result.evidence)).toBe(true);
    }
  });

  it('never emits NaN or Infinity anywhere in the result', () => {
    const result = detectAiWriting((FORMULAIC_TEXT + ' ' + INFORMAL_TEXT).repeat(20));
    expect(Number.isNaN(result.likelihood)).toBe(false);
    for (const item of result.evidence) {
      expect(Number.isNaN(item.weight)).toBe(false);
      expect(Number.isFinite(item.weight)).toBe(true);
    }
    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain('null');
    expect(serialised).not.toContain('Infinity');
  });

  it('is deterministic across repeated calls', () => {
    const a = detectAiWriting(FORMULAIC_TEXT);
    const b = detectAiWriting(FORMULAIC_TEXT);
    const c = detectAiWriting(FORMULAIC_TEXT);
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(a.evidence).not.toBe(b.evidence); // fresh arrays, equal values
  });

  it('does not mutate its input', () => {
    const input = FORMULAIC_TEXT;
    const snapshot = input;
    detectAiWriting(input);
    expect(input).toBe(snapshot);
    expect(typeof input).toBe('string');
  });

  it('uses the exact disclaimer and a single plain summary sentence', () => {
    for (const result of [detectAiWriting(INFORMAL_TEXT), detectAiWriting(FORMULAIC_TEXT)]) {
      expect(result.disclaimer).toBe('Heuristic only — not proof of AI authorship.');
      expect(result.summary.endsWith('.')).toBe(true);
      expect(result.summary.split('.').filter((part) => part.trim().length > 0).length).toBe(1);
      expect(result.summary).toMatch(/^[A-Z]/);
      expect(result.summary.toLowerCase()).not.toMatch(
        /\b(certain|certainly|proven|guaranteed|definitely)\b/,
      );
    }
  });
});

describe('exported pure helpers', () => {
  it('clamps and sanitises numbers', () => {
    expect(clamp01(-4)).toBe(0);
    expect(clamp01(4)).toBe(1);
    expect(clamp01(0.42)).toBe(0.42);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampWeight(-4)).toBe(-1);
    expect(clampWeight(4)).toBe(1);
    expect(clampWeight(Number.NaN)).toBe(0);
  });

  it('classifies likelihood into the three bands', () => {
    expect(classifyLikelihood(0.1)).toBe('low');
    expect(classifyLikelihood(0.34)).toBe('low');
    expect(classifyLikelihood(0.35)).toBe('medium');
    expect(classifyLikelihood(0.64)).toBe('medium');
    expect(classifyLikelihood(0.65)).toBe('high');
    expect(classifyLikelihood(Number.NaN)).toBe('low');
  });

  it('tokenises, splits and matches without side effects', () => {
    expect(tokenizeWords("Don't stop, okay?")).toContain("Don't");
    expect(splitSentences('One. Two! Three?')).toEqual(['One', 'Two', 'Three']);
    const matches = findPhraseMatches('Moreover, this point stands. Furthermore, it grows.', [
      'moreover',
      'furthermore',
    ]);
    expect(matches).toEqual(['Moreover', 'Furthermore']);
    expect(matches.every((match) => match.length > 0)).toBe(true);
  });
});
