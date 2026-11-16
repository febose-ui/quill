/**
 * Style rules: voice, sentence length, wordiness and tone.
 */

import type { Issue, Rule } from '@quill/core';
import {
  defineRule,
  fixWords,
  flagPattern,
  makeIssue,
  scanAsIssues,
  sentenceRanges,
  wordCount,
} from './util';

const CATEGORY = 'style' as const;

const PASSIVE_PATTERN =
  /\b(?:am|is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?(?:[a-z]{3,}ed|written|built|made|done|seen|known|taken|given|found|held|kept|left|lost|sent|shown|thought|brought|bought|caught|taught|felt|meant|read|set|put|cut|hurt|worn|torn|broken|spoken|chosen|forgotten)\b/gi;

export const passiveVoiceRule: Rule = defineRule(
  'passive-voice',
  CATEGORY,
  'suggestion',
  'Passive voice',
  'Passive voice can make writing less direct; consider the active alternative.',
  (context) =>
    scanAsIssues(context.text, PASSIVE_PATTERN, (match, text) => {
      const start = match.index ?? 0;
      return makeIssue(
        'passive-voice',
        CATEGORY,
        'suggestion',
        'Passive voice',
        'Consider rewriting this clause in the active voice.',
        start,
        start + match[0].length,
        text,
      );
    }),
);

const LONG_SENTENCE_WORDS = 30;

export const longSentenceRule: Rule = defineRule(
  'long-sentence',
  CATEGORY,
  'info',
  'Long sentence',
  `Sentences longer than ${LONG_SENTENCE_WORDS} words are hard to follow.`,
  (context) => {
    const issues: Issue[] = [];
    for (const range of sentenceRanges(context.text)) {
      const sentence = context.text.slice(range.start, range.end);
      const words = wordCount(sentence);
      if (words > LONG_SENTENCE_WORDS) {
        issues.push(
          makeIssue(
            'long-sentence',
            CATEGORY,
            'info',
            'Long sentence',
            `This sentence has ${words} words. Consider splitting it into shorter sentences.`,
            range.start,
            range.end,
            context.text,
          ),
        );
      }
    }
    return issues;
  },
);

export const weakIntensifierRule: Rule = defineRule(
  'weak-intensifier',
  CATEGORY,
  'suggestion',
  'Weak intensifier',
  'Intensifiers such as "very" and "really" often weaken prose.',
  (context) =>
    flagPattern(
      context,
      'weak-intensifier',
      CATEGORY,
      'suggestion',
      'Weak intensifier',
      'Consider removing this intensifier or choosing a stronger word.',
      [/\b(?:very|really|extremely|incredibly|absolutely|quite)\b/gi],
    ),
);

export const fillerWordsRule: Rule = defineRule(
  'filler-words',
  CATEGORY,
  'suggestion',
  'Filler words',
  'Filler words add length without adding meaning.',
  (context) =>
    flagPattern(
      context,
      'filler-words',
      CATEGORY,
      'suggestion',
      'Filler words',
      'Consider removing this filler phrase.',
      [
        /\b(?:basically|actually|literally|obviously|clearly|frankly|honestly|you know|I mean|kind of|sort of)\b/gi,
      ],
    ),
);

export const vagueWordsRule: Rule = defineRule(
  'vague-words',
  CATEGORY,
  'suggestion',
  'Vague wording',
  'Prefer specific nouns over vague place-holders.',
  (context) =>
    flagPattern(
      context,
      'vague-words',
      CATEGORY,
      'suggestion',
      'Vague wording',
      'Consider replacing this vague word with something specific.',
      [/\b(?:stuff|things|whatever|nothing much)\b/gi],
    ),
);

export const wordinessRule: Rule = defineRule(
  'wordiness',
  CATEGORY,
  'suggestion',
  'Wordy phrase',
  'A shorter phrase often says the same thing more clearly.',
  (context) =>
    fixWords(context, 'wordiness', CATEGORY, 'suggestion', 'Wordy phrase', [
      { pattern: /\bin order to\b/gi, fix: 'to' },
      { pattern: /\bdue to the fact that\b/gi, fix: 'because' },
      { pattern: /\bat this point in time\b/gi, fix: 'now' },
      { pattern: /\bfor the purpose of\b/gi, fix: 'for' },
      { pattern: /\bin the event that\b/gi, fix: 'if' },
      { pattern: /\bhas the ability to\b/gi, fix: 'can' },
    ]),
);

export const hedgingRule: Rule = defineRule(
  'hedging',
  CATEGORY,
  'suggestion',
  'Hedging',
  'Excessive hedging weakens an otherwise confident statement.',
  (context) =>
    flagPattern(
      context,
      'hedging',
      CATEGORY,
      'suggestion',
      'Hedging',
      'Consider stating this more directly.',
      [/\b(?:I think|I believe|I guess|I suppose|maybe|perhaps|possibly)\b/gi],
    ),
);

export const clicheRule: Rule = defineRule(
  'cliche',
  CATEGORY,
  'suggestion',
  'Cliché',
  'Overused expressions rarely add impact.',
  (context) =>
    flagPattern(
      context,
      'cliche',
      CATEGORY,
      'suggestion',
      'Cliché',
      'Consider replacing this cliché with fresh wording.',
      [
        /\bat the end of the day\b/gi,
        /\bthink outside the box\b/gi,
        /\blow-hanging fruit\b/gi,
        /\bback to square one\b/gi,
        /\bthe ball is in your court\b/gi,
      ],
    ),
);

export const styleRules: Rule[] = [
  passiveVoiceRule,
  longSentenceRule,
  weakIntensifierRule,
  fillerWordsRule,
  vagueWordsRule,
  wordinessRule,
  hedgingRule,
  clicheRule,
];
