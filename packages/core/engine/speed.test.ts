import type { PersonalDictionary } from '@quill/core';
import { expect, it } from 'vitest';
import { textStats } from '@quill/core/analytics';
import { checkText } from '@quill/core/engine';

const dictionary: PersonalDictionary = {
  has: () => false,
  add: () => undefined,
  remove: () => undefined,
  words: () => [],
};

it('checks a 20,000-word document quickly enough to do it while typing', () => {
  const paragraph =
    'The committee met on Tuesday to talk about the new library, and most of the people who came were pleased with the plan. We walked home in the rain because the bus was late.';
  const text = Array.from({ length: 600 }, () => paragraph).join('\n\n');
  checkText(paragraph, 'en-GB', dictionary);

  const start = performance.now();
  checkText(text, 'en-GB', dictionary);
  textStats(text);
  // About 0.3 s from cold. It took 3 s when every full stop re-read the whole text.
  expect(performance.now() - start).toBeLessThan(1500);
});
