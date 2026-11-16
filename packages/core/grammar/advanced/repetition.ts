/**
 * Vocabulary-repetition rules.
 */

import type { Issue, Rule } from '@quill/core';
import {
  defineRule,
  makeIssue,
  sentenceRanges,
  wordsWithOffsets,
  type OffsetWord,
  type TextRange,
} from './util';

const CATEGORY = 'style' as const;

/** Function words that never count as meaningful vocabulary repetition. */
const STOPWORDS: ReadonlySet<string> = new Set([
  'about',
  'after',
  'again',
  'against',
  'although',
  'always',
  'another',
  'anyone',
  'anything',
  'around',
  'because',
  'before',
  'being',
  'between',
  'both',
  'could',
  'during',
  'each',
  'either',
  'every',
  'everything',
  'however',
  'inside',
  'instead',
  'into',
  'itself',
  'just',
  'like',
  'might',
  'moreover',
  'neither',
  'nothing',
  'often',
  'other',
  'outside',
  'perhaps',
  'really',
  'should',
  'similar',
  'since',
  'still',
  'such',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'thing',
  'things',
  'this',
  'those',
  'though',
  'through',
  'throughout',
  'thus',
  'together',
  'under',
  'until',
  'upon',
  'very',
  'whether',
  'which',
  'while',
  'whose',
  'within',
  'without',
  'would',
]);

/** Only consider words of at least this length. */
const MIN_WORD_LENGTH = 4;
/** A word is "repeated" only if it recurs within this many word tokens. */
const REPEAT_WINDOW = 60;
/** Flag the third and later use of the same word within the window. */
const REPEAT_THRESHOLD = 2;

export const vocabularyRepetitionRule: Rule = defineRule(
  'vocabulary-repetition',
  CATEGORY,
  'suggestion',
  'Vocabulary repetition',
  'Flags a word used three or more times in a short span; vary the wording.',
  (context) => {
    const words = wordsWithOffsets(context.text);
    const recent = new Map<string, number[]>();
    const issues: Issue[] = [];

    for (let i = 0; i < words.length; i += 1) {
      const token = words[i];
      if (token === undefined) {
        continue;
      }
      const key = token.word.toLowerCase();
      if (key.length < MIN_WORD_LENGTH || STOPWORDS.has(key)) {
        continue;
      }

      const seen = (recent.get(key) ?? []).filter((index) => i - index <= REPEAT_WINDOW);
      if (seen.length >= REPEAT_THRESHOLD) {
        issues.push(
          makeIssue(
            'vocabulary-repetition',
            CATEGORY,
            'suggestion',
            'Vocabulary repetition',
            `The word "${token.word}" is repeated often in this passage; consider a synonym.`,
            token.start,
            token.end,
            context.text,
          ),
        );
      }
      seen.push(i);
      recent.set(key, seen);
    }

    return issues.sort((a, b) => a.start - b.start || a.end - b.end);
  },
);

/** The first word token of a sentence, with offsets into the original text. */
function firstWord(text: string, range: TextRange): OffsetWord | null {
  const match = /[A-Za-z]+/.exec(text.slice(range.start, range.end));
  if (match === null) {
    return null;
  }
  const index = match.index ?? 0;
  const start = range.start + index;
  return { word: match[0], start, end: start + match[0].length };
}

/** Three or more consecutive sentences starting with the same word. */
const MIN_OPENING_RUN = 3;

export const repeatedSentenceOpeningRule: Rule = defineRule(
  'repeated-sentence-opening',
  CATEGORY,
  'suggestion',
  'Repeated sentence opening',
  'Flags consecutive sentences that begin with the same word.',
  (context) => {
    const ranges = sentenceRanges(context.text);
    if (ranges.length < MIN_OPENING_RUN) {
      return [];
    }

    const openers = ranges.map((range) => firstWord(context.text, range));
    const issues: Issue[] = [];
    let runStart = 0;

    for (let i = 1; i <= openers.length; i += 1) {
      const previous = openers[i - 1];
      const current = i < openers.length ? openers[i] : null;
      const same =
        previous !== null && previous !== undefined && current !== null && current !== undefined
          ? previous.word.toLowerCase() === current.word.toLowerCase()
          : false;

      if (!same) {
        if (i - runStart >= MIN_OPENING_RUN) {
          for (let j = runStart + 1; j < i; j += 1) {
            const opener = openers[j];
            if (opener !== null && opener !== undefined) {
              issues.push(
                makeIssue(
                  'repeated-sentence-opening',
                  CATEGORY,
                  'suggestion',
                  'Repeated sentence opening',
                  `Several consecutive sentences start with "${opener.word}"; try a different opening.`,
                  opener.start,
                  opener.end,
                  context.text,
                ),
              );
            }
          }
        }
        runStart = i;
      }
    }

    return issues.sort((a, b) => a.start - b.start || a.end - b.end);
  },
);

export const repetitionRules: Rule[] = [vocabularyRepetitionRule, repeatedSentenceOpeningRule];
