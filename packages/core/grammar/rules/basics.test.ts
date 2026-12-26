import type { PersonalDictionary } from '@quill/core';
import { expect, it } from 'vitest';
import { checkText } from '@quill/core/engine';
import { BASIC_RULES } from './basics';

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

const MISTAKES: Array<[text: string, corrected: string]> = [
  ['She bought a umbrella.', 'She bought an umbrella.'],
  ['He is an university student.', 'He is a university student.'],
  ['It took a hour.', 'It took an hour.'],
  ['I has a dog.', 'I have a dog.'],
  ['We was late.', 'We were late.'],
  ['He go to school.', 'He goes to school.'],
  ['My parents lives in Porto.', 'My parents live in Porto.'],
  ['Each of the boys have a bike.', 'Each of the boys has a bike.'],
  ['I have went home.', 'I have gone home.'],
  ["He didn't went.", "He didn't go."],
  ['What did he said?', 'What did he say?'],
  ['He should went earlier.', 'He should go earlier.'],
  ['She might comes tomorrow.', 'She might come tomorrow.'],
  ['Do he like tea?', 'Does he like tea?'],
  ['Where does he lives?', 'Where does he live?'],
  ['I have too much friends.', 'I have too many friends.'],
  ['How much apples do you need?', 'How many apples do you need?'],
  ['I am taller then him.', 'I am taller than him.'],
  ['I want to loose weight.', 'I want to lose weight.'],
  ['I use to smoke.', 'I used to smoke.'],
  ['He was use to it.', 'He was used to it.'],
  ['We are suppose to go.', 'We are supposed to go.'],
  ["The cat licked it's paw.", 'The cat licked its paw.'],
  ["Who's book is this?", 'Whose book is this?'],
  ['She is to young to drive.', 'She is too young to drive.'],
  ['I would like a peace of cake.', 'I would like a piece of cake.'],
  ['I can here you.', 'I can hear you.'],
  ['I red the book yesterday.', 'I read the book yesterday.'],
  ['He new the answer.', 'He knew the answer.'],
  ['He gave me a complement on my dress.', 'He gave me a compliment on my dress.'],
  ['The principle of our school.', 'The principal of our school.'],
  ['Between you and I.', 'Between you and me.'],
  ['I seen it.', 'I saw it.'],
  ['I am agree.', 'I agree.'],
  ['I look forward to see you.', 'I look forward to seeing you.'],
  ['It depends to him.', 'It depends on him.'],
  ['The meeting is in Monday.', 'The meeting is on Monday.'],
  ['I am interesting in history.', 'I am interested in history.'],
  ["I didn't do nothing.", "I didn't do anything."],
  ['She is the most tallest.', 'She is the tallest.'],
  ['He is best player in the team.', 'He is the best player in the team.'],
  ['She teached me.', 'She taught me.'],
  ['Two womans came.', 'Two women came.'],
];

it.each(MISTAKES)('corrects %s', (text, corrected) => {
  const found = corrections(text);
  expect(found).toHaveLength(1);
  const [issue] = found;
  if (!issue) return;
  const fix = issue.replacements[0]?.value ?? '';
  expect(text.slice(0, issue.start) + fix + text.slice(issue.end)).toBe(corrected);
});

it('has an example of every rule', () => {
  const unused = BASIC_RULES.filter(
    ({ pattern }) => !MISTAKES.some(([text]) => text.search(pattern) >= 0),
  );
  expect(unused.map(({ id }) => id)).toEqual([]);
});

it.each([
  'It was a one-off, a European idea and a useful tool.',
  'A unanimous vote is a union rule.',
  'Vitamin a is good; option a is too.',
  'She gave an honest answer in an hour.',
  'We stayed at an hotel by an historic site.',
  'He sent an sms and an mp3.',
  'It is an unusual, an urgent and an important case.',
  'You have a unique view and a ukulele.',
  'I insist he go home.',
  'Do it now! Would you like it?',
  'What they did left me cold.',
  'The tools they use to work are old.',
  'How much students pay varies.',
  'If you can, went the joke, do.',
  'It got better then.',
  'He is home. New the shop was not.',
  "It's name-calling, and it's own-brand.",
  'We sat in Monday traffic.',
  'The class is interesting in many ways.',
  'I will never ever go.',
  '- Buy milk\n- Call the bank',
  'The answer is 5 - 3.',
  'He is best known for his poems.',
  'She has seen it, and they have done it.',
  'I look forward to work on Monday being quiet.',
  'They have come home and have run far.',
  'The two old men sat.',
  'Red the colour was.',
])('leaves correct English alone: %s', (text) => {
  expect(corrections(text)).toEqual([]);
});
