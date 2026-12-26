import type { PersonalDictionary } from '@quill/core';
import { describe, expect, it } from 'vitest';
import { checkText } from '@quill/core/engine';

interface TuningItem {
  text: string;
  errors: Array<{ start: number; end: number; fix: string }>;
}

// Loaded by path: the engine's files are type-checked with its own settings.
const tuningFile = new URL('../../../engine/evals/tuning/usage.ts', import.meta.url).pathname;
const { TUNING_USAGE } = (await import(tuningFile)) as { TUNING_USAGE: TuningItem[] };

const dictionary: PersonalDictionary = {
  has: () => false,
  add: () => undefined,
  remove: () => undefined,
  words: () => [],
};

const corrections = (text: string) =>
  checkText(text, 'en-GB', dictionary).filter(
    ({ category }) => category !== 'style' && category !== 'readability',
  );

function fixed(text: string): string {
  return corrections(text)
    .sort((a, b) => b.start - a.start)
    .reduce(
      (current, { start, end, replacements: [first] }) =>
        first ? current.slice(0, start) + first.value + current.slice(end) : current,
      text,
    );
}

describe('usage rules shared with the desktop engine', () => {
  it.each(TUNING_USAGE.map(({ text, errors }) => ({ text, error: errors[0] })))(
    'corrects $text',
    ({ text, error }) => {
      expect(error).toBeDefined();
      if (!error) return;
      expect(fixed(text)).toBe(text.slice(0, error.start) + error.fix + text.slice(error.end));
    },
  );

  it('reports a word once when it is both misspelled and misused', () => {
    expect(corrections('He types fastly.').map(({ ruleId }) => ruleId)).toEqual(['fastly']);
  });
});

it.each([
  'Does he have a car?',
  'Did she have lunch?',
  'Make it have a handle.',
  'He and she are here.',
  'One of you is right.',
  'Your welcome was very warm.',
  'Any advice you give helps.',
  'To effect change, act now.',
])('leaves correct English alone: %s', (text) => {
  expect(corrections(text)).toEqual([]);
});

it.each([
  ['They was here.', 'They were here.'],
  ['He have a dog.', 'He has a dog.'],
  ['Your the best.', "You're the best."],
  ['I advice you to go.', 'I advise you to go.'],
])('still corrects %s', (text, expected) => {
  expect(fixed(text)).toBe(expected);
});
