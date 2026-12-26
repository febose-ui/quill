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

/** Words that describe a state ("I am tired"), and plain facts nobody would put another way ("it was cancelled"). */
const STATE =
  'indeed|tired|married|engaged|divorced|retired|interested|excited|bored|worried|scared|surprised|pleased|delighted|satisfied|disappointed|confused|concerned|embarrassed|annoyed|relaxed|stressed|shocked|exhausted|located|based|related|limited|involved|prepared|qualified|experienced|supposed|used|allowed|needed|required|closed|finished|cancelled|canceled|delayed|crowded|complicated|detailed|advanced|gifted|talented|dressed|called|named|hundred|left|lost|done|set|gone|cut|hurt|worn|broken';

const PASSIVE_PATTERN = new RegExp(
  String.raw`\b(?:am|is|are|was|were|be|been|being)\s+(?:\w+ly\s+)?(?!(?:${STATE})\b)(?:[a-z]{3,}ed|written|built|made|done|seen|known|taken|given|found|held|kept|left|lost|sent|shown|thought|brought|bought|caught|taught|felt|meant|read|set|put|cut|hurt|worn|torn|broken|spoken|chosen|forgotten)\b`,
  'gi',
);

export const passiveVoiceRule: Rule = defineRule(
  'passive-voice',
  CATEGORY,
  'suggestion',
  'Passive voice',
  'Passive voice can make writing less direct; consider the active alternative.',
  (context) => {
    const issues = scanAsIssues(context.text, PASSIVE_PATTERN, (match, text) => {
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
    });
    // A passive here and there is good English; only a text that leans on them is worth a note.
    return issues.length * 3 > sentenceRanges(context.text).length ? issues : [];
  },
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
      [
        /\b(?:really|extremely|incredibly|absolutely)\b/gi,
        /(?<!\b(?:the|this|that|my|your|his|her|its|our|their|you|thanks) )\bvery\b/gi, // "the very first", "thank you very much"
        /(?<!\bnot )\bquite\b(?! (?:a|an|the)\b)/gi, // "quite a while"
      ],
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
        /\b(?:basically|actually|literally|obviously|frankly)\b/gi,
        /\b(?:clearly|honestly|I mean)(?=,)/gi, // not "speak clearly"
        /(?<=, )you know(?=[,.!?])|(?<=(?:^|[.!?]\s))you know(?=,)/gi, // not "do you know"
        // "It is kind of slow", not "what kind of dog".
        /(?<=\b(?:is|are|was|were|am|be|been|feel|feels|felt|look|looks|looked|just|I|we|they|he|she|it) )(?:kind|sort) of\b/gi,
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
      [/(?<!\bhow (?:are|were) )\b(?:stuff|things|nothing much)\b/gi, /\bwhatever(?=[.,;!?]|$)/gi],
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
      [
        /\b(?:I guess|I suppose|maybe(?! (?:later|next time|not|so|tomorrow)\b)|perhaps|possibly)\b/gi,
        // "I believe you" and "I think of her" are not hedges.
        /(?<!\bwho )\bI (?:think|believe)\b(?! (?:in|of|about|so)\b| (?:you|him|her|them|me|us|it)(?:[.,;!?]|$))/gi,
      ],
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
