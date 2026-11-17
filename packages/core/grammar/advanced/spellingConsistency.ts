/**
 * UK / US spelling-consistency rules. These are simple, deterministic word
 * lists — no dictionary service and no model.
 */

import type { Issue, Rule } from '@quill/core';
import {
  defineRule,
  escapeRegExp,
  fixWords,
  makeIssue,
  matchCase,
  replacement,
  type WordFix,
} from './util';

const CATEGORY = 'style' as const;

interface SpellingPair {
  uk: string;
  us: string;
}

const PAIRS: readonly SpellingPair[] = [
  { uk: 'colour', us: 'color' },
  { uk: 'honour', us: 'honor' },
  { uk: 'behaviour', us: 'behavior' },
  { uk: 'organise', us: 'organize' },
  { uk: 'organised', us: 'organized' },
  { uk: 'organising', us: 'organizing' },
  { uk: 'organisation', us: 'organization' },
  { uk: 'realise', us: 'realize' },
  { uk: 'realised', us: 'realized' },
  { uk: 'realising', us: 'realizing' },
  { uk: 'centre', us: 'center' },
  { uk: 'licence', us: 'license' },
  { uk: 'defence', us: 'defense' },
  { uk: 'travelling', us: 'traveling' },
  { uk: 'cancelled', us: 'canceled' },
  { uk: 'favourite', us: 'favorite' },
  { uk: 'neighbour', us: 'neighbor' },
  { uk: 'analyse', us: 'analyze' },
  { uk: 'apologise', us: 'apologize' },
  { uk: 'emphasise', us: 'emphasize' },
  { uk: 'catalogue', us: 'catalog' },
  { uk: 'grey', us: 'gray' },
  { uk: 'programme', us: 'program' },
];

function wordPattern(word: string): RegExp {
  return new RegExp(`\\b${escapeRegExp(word)}\\b`, 'gi');
}

/** Flag spellings that do not match the checked locale. */
export const ukUsSpellingRule: Rule = defineRule(
  'uk-us-spelling',
  CATEGORY,
  'suggestion',
  'UK/US spelling',
  'Flags spellings that disagree with the chosen en-GB or en-US locale.',
  (context) => {
    const preferUk = context.locale === 'en-GB';
    const variant = preferUk ? 'British' : 'American';
    const fixes: WordFix[] = PAIRS.map(({ uk, us }) => ({
      pattern: wordPattern(preferUk ? us : uk),
      fix: preferUk ? uk : us,
      note: `Use the ${variant} spelling for this word.`,
    }));
    return fixWords(context, 'uk-us-spelling', CATEGORY, 'suggestion', 'UK/US spelling', fixes);
  },
);

/** Flag a text that mixes both spellings of the same word. */
export const mixedSpellingRule: Rule = defineRule(
  'mixed-spelling',
  CATEGORY,
  'suggestion',
  'Mixed spelling',
  'Flags a passage that uses both the UK and the US spelling of the same word.',
  (context) => {
    const issues: Issue[] = [];
    for (const { uk, us } of PAIRS) {
      const ukMatches = Array.from(context.text.matchAll(wordPattern(uk)));
      const usMatches = Array.from(context.text.matchAll(wordPattern(us)));
      if (ukMatches.length === 0 || usMatches.length === 0) {
        continue;
      }

      const firstUk = ukMatches[0]?.index ?? 0;
      const firstUs = usMatches[0]?.index ?? 0;
      const keepUk = firstUk < firstUs;
      const preferred = keepUk ? uk : us;
      const inconsistent = keepUk ? usMatches : ukMatches;

      for (const match of inconsistent) {
        const start = match.index ?? 0;
        issues.push(
          makeIssue(
            'mixed-spelling',
            CATEGORY,
            'suggestion',
            'Mixed spelling',
            `Use "${preferred}" consistently instead of "${match[0]}".`,
            start,
            start + match[0].length,
            context.text,
            [replacement(matchCase(match[0], preferred))],
          ),
        );
      }
    }
    return issues.sort((a, b) => a.start - b.start || a.end - b.end);
  },
);

export const spellingRules: Rule[] = [ukUsSpellingRule, mixedSpellingRule];
