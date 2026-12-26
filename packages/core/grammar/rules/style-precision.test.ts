import { describe, expect, it } from 'vitest';
import { checkText } from '@quill/core/engine';

const STYLE = new Set([
  'weak-intensifier',
  'filler-words',
  'vague-words',
  'hedging',
  'passive-voice',
  'all-caps-word',
]);
const dictionary = { has: () => false, add: () => {}, remove: () => {}, words: () => [] };
const flagged = (text: string): string[] =>
  checkText(text, 'en-GB', dictionary)
    .filter((issue) => STYLE.has(issue.ruleId))
    .map((issue) => issue.original);

describe('style words used in their ordinary sense', () => {
  it.each([
    'What kind of dog is that?',
    'It is a new sort of engine.',
    'Do you know him?',
    'I hope you know the way.',
    'This is what I mean by progress.',
    'Please speak clearly.',
    'She answered honestly.',
    'I believe you.',
    'We share a history, and I believe in it.',
    'I think of her often.',
    'I think so.',
    'This is the very first page.',
    'We stayed for quite a while.',
    'That is not quite right.',
    'Choose whatever you like.',
    'Thank you very much for your help.',
    'How are things?',
    'Maybe later.',
    'I am tired and she was so excited.',
    'It is indeed on the left.',
    'Sorry, the train was cancelled.',
    'Send it ASAP to UNICEF and the WHO.',
  ])('leaves "%s" alone', (text) => {
    expect(flagged(text)).toEqual([]);
  });

  it.each([
    ['It is kind of slow.', 'kind of'],
    ['The plan, you know, might fail.', 'you know'],
    ['I mean, it was late.', 'I mean'],
    ['Clearly, this will not work.', 'Clearly'],
    ['Honestly, nobody asked.', 'Honestly'],
    ['I think it works.', 'I think'],
    ['I believe you should leave.', 'I believe'],
    ['The soup was very hot.', 'very'],
    ['The film was quite long.', 'quite'],
    ['We could go home or whatever.', 'whatever'],
    ['The report was carefully written by the board.', 'was carefully written'],
    ['This is IMPORTANT.', 'IMPORTANT'],
  ])('still flags "%s"', (text, original) => {
    expect(flagged(text)).toEqual([original]);
  });
});

it('notes passives only in a text that leans on them', () => {
  const passives = (text: string) =>
    checkText(text, 'en-GB', dictionary).filter(({ ruleId }) => ruleId === 'passive-voice').length;
  expect(
    passives(
      'The harbour closed on Monday. The wall was damaged in the storm. Boats go north now. Buses run every hour.',
    ),
  ).toBe(0);
  expect(
    passives('The wall was damaged. The boats were moved. The roof was repaired. We waited.'),
  ).toBe(3);
});

it('leaves sentences written wholly in capitals alone', () => {
  const issues = (text: string) =>
    checkText(text, 'en-GB', dictionary).filter(({ ruleId }) => ruleId === 'all-caps-word');
  expect(issues('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.')).toEqual([]);
  expect(issues('IMPORTANT INFORMATION FOR ALL STAFF.')).toEqual([]);
  expect(issues('NOTE: Bring your ID.')).toEqual([]);
  expect(issues('This is IMPORTANT.')).toHaveLength(1);
  expect(issues('This is REALLY IMPORTANT.')).toHaveLength(2);
});
