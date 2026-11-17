/**
 * Sentence-length variety rules.
 */

import type { Issue, Rule } from '@quill/core';
import { defineRule, makeIssue, sentenceRanges, wordCount } from './util';

const CATEGORY = 'style' as const;

/** Three or more consecutive sentences within one word of each other in length. */
const MIN_MONOTONOUS_RUN = 3;
const MAX_WORD_DELTA = 1;

export const sentenceLengthVarietyRule: Rule = defineRule(
  'sentence-length-variety',
  CATEGORY,
  'info',
  'Sentence-length variety',
  'Several sentences of almost identical length make prose monotonous; vary the rhythm.',
  (context) => {
    const ranges = sentenceRanges(context.text);
    if (ranges.length < MIN_MONOTONOUS_RUN) {
      return [];
    }

    const counts = ranges.map((range) => wordCount(context.text.slice(range.start, range.end)));
    const issues: Issue[] = [];
    let runStart = 0;

    for (let i = 1; i <= ranges.length; i += 1) {
      const previous = counts[i - 1];
      const current = i < ranges.length ? counts[i] : undefined;
      const similar =
        previous !== undefined && current !== undefined
          ? Math.abs(current - previous) <= MAX_WORD_DELTA
          : false;

      if (!similar) {
        if (i - runStart >= MIN_MONOTONOUS_RUN) {
          for (let j = runStart + 1; j < i; j += 1) {
            const range = ranges[j];
            if (range !== undefined) {
              issues.push(
                makeIssue(
                  'sentence-length-variety',
                  CATEGORY,
                  'info',
                  'Sentence-length variety',
                  `This sentence is similar in length to the ones before it (${counts[j] ?? 0} words); consider varying the rhythm.`,
                  range.start,
                  range.end,
                  context.text,
                ),
              );
            }
          }
        }
        runStart = i;
      }
    }

    return issues;
  },
);

/** Sentences beyond this length are hard to follow. */
const LONG_SENTENCE_WORDS = 40;

export const overlongSentenceRule: Rule = defineRule(
  'overlong-sentence',
  CATEGORY,
  'suggestion',
  'Overlong sentence',
  `Flags sentences longer than ${LONG_SENTENCE_WORDS} words for splitting.`,
  (context) => {
    const issues: Issue[] = [];
    for (const range of sentenceRanges(context.text)) {
      const words = wordCount(context.text.slice(range.start, range.end));
      if (words > LONG_SENTENCE_WORDS) {
        issues.push(
          makeIssue(
            'overlong-sentence',
            CATEGORY,
            'suggestion',
            'Overlong sentence',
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

export const varietyRules: Rule[] = [sentenceLengthVarietyRule, overlongSentenceRule];
