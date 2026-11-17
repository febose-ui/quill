/**
 * Wordiness and redundant-phrase rules.
 */

import type { Rule } from '@quill/core';
import { defineRule, fixWords, type WordFix } from './util';

const CATEGORY = 'style' as const;

/** Phrases that say the same thing twice ("past history", "repeat again"). */
const REDUNDANT_FIXES: WordFix[] = [
  { pattern: /\bpast\s+history\b/gi, fix: 'history' },
  { pattern: /\bend\s+result\b/gi, fix: 'result' },
  { pattern: /\bfinal\s+outcome\b/gi, fix: 'outcome' },
  { pattern: /\brepeat\s+again\b/gi, fix: 'repeat' },
  { pattern: /\breturn\s+back\b/gi, fix: 'return' },
  { pattern: /\beach\s+and\s+every\b/gi, fix: 'every' },
  { pattern: /\bfirst\s+and\s+foremost\b/gi, fix: 'first' },
  { pattern: /\btrue\s+facts\b/gi, fix: 'facts' },
  { pattern: /\bfuture\s+plans\b/gi, fix: 'plans' },
  { pattern: /\babsolutely\s+essential\b/gi, fix: 'essential' },
  { pattern: /\bvery\s+unique\b/gi, fix: 'unique' },
  { pattern: /\bclose\s+proximity\b/gi, fix: 'proximity' },
  { pattern: /\badded\s+bonus\b/gi, fix: 'bonus' },
  { pattern: /\bunexpected\s+surprise\b/gi, fix: 'surprise' },
  { pattern: /\bbasic\s+fundamentals\b/gi, fix: 'fundamentals' },
];

export const redundantPhraseRule: Rule = defineRule(
  'redundant-phrase',
  CATEGORY,
  'suggestion',
  'Redundant phrase',
  'Flags phrases that repeat the same idea, such as "past history" or "repeat again".',
  (context) =>
    fixWords(
      context,
      'redundant-phrase',
      CATEGORY,
      'suggestion',
      'Redundant phrase',
      REDUNDANT_FIXES,
    ),
);

/** Longer phrases that can be replaced by a single, clearer word. */
const WORDY_FIXES: WordFix[] = [
  { pattern: /\bin\s+the\s+near\s+future\b/gi, fix: 'soon' },
  { pattern: /\bat\s+the\s+present\s+time\b/gi, fix: 'now' },
  { pattern: /\bby\s+virtue\s+of\s+the\s+fact\s+that\b/gi, fix: 'because' },
  { pattern: /\bon\s+a\s+regular\s+basis\b/gi, fix: 'regularly' },
  { pattern: /\bin\s+spite\s+of\s+the\s+fact\s+that\b/gi, fix: 'although' },
  { pattern: /\bcome\s+to\s+the\s+conclusion\s+that\b/gi, fix: 'conclude' },
  { pattern: /\bin\s+the\s+event\s+of\b/gi, fix: 'if' },
  { pattern: /\bwith\s+regard\s+to\b/gi, fix: 'about' },
  { pattern: /\bfor\s+the\s+purpose\s+of\b/gi, fix: 'for' },
  { pattern: /\bhave\s+a\s+tendency\s+to\b/gi, fix: 'tend to' },
];

export const wordyPhraseRule: Rule = defineRule(
  'wordy-phrase',
  CATEGORY,
  'suggestion',
  'Wordy phrase',
  'Flags multi-word phrases that can usually be shortened without losing meaning.',
  (context) =>
    fixWords(context, 'wordy-phrase', CATEGORY, 'suggestion', 'Wordy phrase', WORDY_FIXES),
);

export const wordinessRules: Rule[] = [redundantPhraseRule, wordyPhraseRule];
