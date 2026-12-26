import type { Issue, PersonalDictionary } from '@quill/core';
import { describe, expect, it } from 'vitest';
import { runEngineCheck } from '@quill/core/engine';
import { analyzeReadability } from '@quill/core/readability';

const personalDictionary: PersonalDictionary = {
  has: () => false,
  add: () => undefined,
  remove: () => undefined,
  words: () => [],
};
const mistakes = (text: string): Issue[] =>
  runEngineCheck({
    text,
    locale: 'en-GB',
    personalDictionary,
    options: { checkStyle: false },
  });

describe('correct writing is left alone', () => {
  it.each([
    'Benfica beat Porto at the Estádio da Luz on Saturday night.',
    'José Müller-Østergård moved from Kraków to São Paulo in 2019.',
    'Siobhan met Nguyen Thi Hoa in Coimbra.',
    'The café ran a résumé workshop.',
    'As Smith et al. (2021) argue, the data is not neutral.',
    'Run `npm install` and then open src/index.ts in your editor.',
    'Write to maria.silva@example.com or visit https://example.com/teh-guide?x=1.',
    'The function returns null when userId is undefined.',
    'He had had enough of the noise by then.',
    'Call `fn(x, i)` and read `eslint:all` in the guide.',
    'It works... mostly.',
    'It is cheap compared to many others.',
    'The shop opens from early to late.',
    'This led to much debate.',
    'I know that that decision was difficult.',
    'Ontem fui ao mercado com a minha irmã e comprámos fruta fresca.',
  ])('%s', (text) => expect(mistakes(text)).toEqual([]));
});

describe('mistakes are still found', () => {
  it.each([
    ['Teh cat sat down.', 'Teh', 'The'],
    ['Realy good work.', 'Realy', 'Really'],
    ['Maria will recieve it.', 'recieve', 'receive'],
    ['We went to teh Benfica game.', 'teh', 'the'],
    ['Bom dia, tudo bem com você?\nI recieve it.', 'recieve', 'receive'],
  ])('%s', (text, original, replacement) => {
    const found = mistakes(text);
    expect(found.map((issue) => issue.original)).toEqual([original]);
    expect(found[0]?.replacements[0]?.value).toBe(replacement);
  });

  it('reports a word typed three times', () => {
    expect(mistakes('He had had had enough.')).toHaveLength(1);
  });
});

it('calls a sentence hard to read only when it is also long', () => {
  expect(analyzeReadability('We intentionally ignore dependency versions.').issues).toEqual([]);
});

it.each(['It is to late.', 'There are to many people.', 'You talk to much!', 'It was way to hot.'])(
  'offers "too" in: %s',
  (text) => {
    const [issue] = runEngineCheck({ text, locale: 'en-US', personalDictionary });
    expect(issue).toMatchObject({ ruleId: 'to-too', original: 'to' });
  },
);

it.each([
  'It was ok, lol.',
  'The wifi went down during lockdown.',
  'Our onboarding chatbot is on the roadmap.',
  'Two influencers started a vlog.',
  'The adapter in the webview reads the config from a worktree.',
  'Each repo has a codebase and a monorepo toolchain.',
  'The textarea sits in an iframe with debounce and whitespace handling.',
  'Run npm and pnpm after the typecheck.',
  'The app has two dialogs.',
])('knows everyday modern words: %s', (text) => {
  for (const locale of ['en-GB', 'en-US'] as const) {
    const found = runEngineCheck({ text, locale, personalDictionary });
    expect(found.filter((issue) => issue.ruleId === 'spelling')).toEqual([]);
  }
});
