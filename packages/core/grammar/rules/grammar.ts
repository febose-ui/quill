/**
 * Grammar and commonly-confused-word rules.
 */

import type { Rule } from '@quill/core';
import { defineRule, fixWords, makeIssue, replacement, scanAsIssues } from './util';

const CATEGORY = 'grammar' as const;

export const repeatedWordRule: Rule = defineRule(
  'repeated-word',
  CATEGORY,
  'warning',
  'Repeated word',
  'The same word appears twice in a row.',
  (context) =>
    // Match the whole run so the 3rd+ word is covered, and only allow
    // horizontal whitespace so a normal line wrap is not a false positive
    // (BUGS-core-algorithms 4). "He had had enough" and "I know that that is
    // true" are correct English.
    scanAsIssues(
      context.text,
      /(?!\b(?:had had|that that)\b(?! (?:had|that)\b))\b(\w+)(?:[ \t]+\1)+\b/gi,
      (match, text) => {
        const start = match.index ?? 0;
        const end = start + match[0].length;
        const word = match[1] ?? '';
        return makeIssue(
          'repeated-word',
          CATEGORY,
          'warning',
          'Repeated word',
          `The word "${word}" is repeated.`,
          start,
          end,
          text,
          [replacement(word, word)],
        );
      },
    ),
);

export const couldHaveRule: Rule = defineRule(
  'could-have',
  CATEGORY,
  'warning',
  'Could have, not could of',
  'The modal verbs could/should/would/must are followed by "have", not "of".',
  (context) =>
    fixWords(context, 'could-have', CATEGORY, 'warning', 'Could have, not could of', [
      {
        pattern: /\b(could|should|would|must)\s+of\b/gi,
        fix: (match) => `${match[1]} have`,
        note: 'Use "have" after a modal verb, not "of".',
      },
    ]),
);

const POSITIVE: Record<string, string> = {
  nobody: 'anybody',
  nothing: 'anything',
  never: 'ever',
};

export const doubleNegativeRule: Rule = defineRule(
  'double-negative',
  CATEGORY,
  'warning',
  'Double negative',
  'Two negatives in one clause cancel each other out.',
  (context) =>
    fixWords(context, 'double-negative', CATEGORY, 'warning', 'Double negative', [
      {
        pattern:
          /\b(?:don't|doesn't|didn't|can't|couldn't|won't|wouldn't)\s+(?:have\s+)?(?:no(?!\s+(?:the|what|how|who|where|why|when|if|him|her|them|my|your)\b)|none|nobody|nothing|never)\b/gi, // not \"I don't no him\", a slip for \"know\"
        fix: (match) =>
          match[0].replace(
            /\b(?:none|nobody|nothing|never|no)$/i,
            (word) => POSITIVE[word.toLowerCase()] ?? 'any',
          ),
        note: 'Avoid using two negatives in the same clause.',
      },
      {
        pattern: /\bnever\s+(?:none|nobody|nothing)\b/gi,
        fix: (match) => match[0].replace(/\w+$/, (word) => POSITIVE[word.toLowerCase()] ?? 'any'),
        note: 'Avoid using two negatives in the same clause.',
      },
    ]),
);

export const itsApostropheRule: Rule = defineRule(
  'its-apostrophe',
  CATEGORY,
  'error',
  'Incorrect apostrophe in "its"',
  'The possessive "its" has no apostrophe; "it\'s" means "it is".',
  (context) =>
    fixWords(context, 'its-apostrophe', CATEGORY, 'error', 'Incorrect apostrophe in "its"', [
      {
        // A straight/curly quote immediately before "its" means the apostrophe
        // is a closing quote (e.g. the quoted word 'its'), not a bad possessive.
        pattern: /(?<!['‘’])\bits'(?![A-Za-z])/gi,
        fix: "it's",
        note: '"its\'" is never correct. Use "it\'s" (it is) or "its" (possessive).',
      },
    ]),
);

export const theirThereTheyreRule: Rule = defineRule(
  'their-there-theyre',
  CATEGORY,
  'error',
  "Their / there / they're",
  'These three homophones are not interchangeable.',
  (context) =>
    fixWords(context, 'their-there-theyre', CATEGORY, 'error', "Their / there / they're", [
      {
        pattern: /\btheir(?=\s+(?:is|are|was|were)\b)/gi,
        fix: (match) => (match[0].startsWith('T') ? 'There' : 'there'),
        note: 'Use "there" before a form of "to be".',
      },
      {
        // "Is there going to be a delay?" is right, so "there" only counts as the subject.
        pattern: /(?:(?<=(?:^|[.!?]\s+|\n))there|\btheir)(?=\s+going\b)/gi,
        fix: (match) => (match[0].startsWith('T') ? "They're" : "they're"),
        note: 'Use "they\'re" (they are) before "going".',
      },
    ]),
);

export const yourYoureRule: Rule = defineRule(
  'your-youre',
  CATEGORY,
  'error',
  "Your / you're",
  '"Your" is possessive; "you\'re" means "you are".',
  (context) =>
    fixWords(context, 'your-youre', CATEGORY, 'error', "Your / you're", [
      {
        // "Your welcome was warm" is right; the reply to thanks stands alone.
        pattern: /(?:(?<=(?:^|[.!?]\s+|\n))your(?=\s+welcome(?:[.!,]|$))|\byour(?=\s+the\b))/gi,
        fix: (match) => (match[0].startsWith('Y') ? "You're" : "you're"),
        note: 'Use "you\'re" (you are) here.',
      },
    ]),
);

export const toTooRule: Rule = defineRule(
  'to-too',
  CATEGORY,
  'error',
  'To / too',
  '"Too" means "also" or "excessively"; "to" is a preposition or infinitive marker.',
  (context) =>
    fixWords(context, 'to-too', CATEGORY, 'error', 'To / too', [
      {
        // "To" is right in "compared to many others" and "from early to late", so
        // the word before has to be one that "too" follows.
        pattern:
          /(?<=\b(?:am|is|are|was|were|be|been|way|far|not|it[’']s|that[’']s|i[’']m)\s+)to(?=\s+(?:much|late|early|hot|cold|difficult|easy)\b)/gi,
        fix: 'too',
        note: 'Use "too" to mean "excessively".',
      },
      {
        pattern:
          /(?<=\b(?:there (?:are|were)|have|has|had|got|way|far)\s+)to(?=\s+(?:many|few)\b)/gi,
        fix: 'too',
        note: 'Use "too" to mean "excessively".',
      },
      {
        pattern: /\bto(?=\s+much\s*(?:[.!?,;]|$))/gi,
        fix: 'too',
        note: 'Use "too" to mean "excessively".',
      },
    ]),
);

export const affectEffectRule: Rule = defineRule(
  'affect-effect',
  CATEGORY,
  'warning',
  'Affect / effect',
  '"Affect" is usually a verb; "effect" is usually a noun.',
  (context) =>
    fixWords(context, 'affect-effect', CATEGORY, 'warning', 'Affect / effect', [
      {
        // To "effect a change" is to bring it about.
        pattern:
          /\b(will|would|can|could|may|might|does|do|did|to)\s+effect\b(?!\s+(?:a\s+|the\s+|real\s+|this\s+)?(?:change|repairs|transition|transfer))/gi,
        fix: (match) => `${match[1]} affect`,
        note: 'Use the verb "affect" here.',
      },
      {
        pattern: /\b(an|the|a)\s+affect\b/gi,
        fix: (match) => `${match[1]} effect`,
        note: 'Use the noun "effect" here.',
      },
    ]),
);

export const aLotRule: Rule = defineRule(
  'a-lot',
  CATEGORY,
  'error',
  '"Alot" is one word',
  'The correct spelling is the two words "a lot".',
  (context) =>
    fixWords(context, 'a-lot', CATEGORY, 'error', '"Alot" is one word', [
      { pattern: /\balot\b/gi, fix: 'a lot', note: 'Write "a lot" as two words.' },
    ]),
);

export const irregardlessRule: Rule = defineRule(
  'irregardless',
  CATEGORY,
  'warning',
  'Use "regardless"',
  '"Irregardless" is non-standard; use "regardless".',
  (context) =>
    fixWords(context, 'irregardless', CATEGORY, 'warning', 'Use "regardless"', [
      {
        pattern: /\birregardless\b/gi,
        fix: 'regardless',
        note: 'Use the standard word "regardless".',
      },
    ]),
);

const COMPARATIVE_FIXES: Record<string, string> = {
  better: 'better',
  best: 'best',
  worse: 'worse',
  worst: 'worst',
  easier: 'easier',
  easiest: 'easiest',
  harder: 'harder',
  hardest: 'hardest',
  faster: 'faster',
  fastest: 'fastest',
  less: 'less',
  least: 'least',
};

export const doubleComparativeRule: Rule = defineRule(
  'double-comparative',
  CATEGORY,
  'warning',
  'Double comparative',
  'Do not stack "more"/"most" on a word that is already comparative.',
  (context) =>
    fixWords(context, 'double-comparative', CATEGORY, 'warning', 'Double comparative', [
      {
        pattern:
          /\b(?:more|most)\s+(?:better|best|worse|worst|easier|easiest|harder|hardest|faster|fastest|less|least)\b/gi,
        fix: (match) => {
          const parts = match[0].trim().split(/\s+/);
          const tail = parts[parts.length - 1] ?? '';
          return COMPARATIVE_FIXES[tail.toLowerCase()] ?? tail;
        },
        note: 'Use a single comparative or superlative form.',
      },
    ]),
);

export const fewerLessRule: Rule = defineRule(
  'fewer-less',
  CATEGORY,
  'warning',
  'Fewer / less',
  'Use "fewer" with countable nouns and "less" with masses.',
  (context) =>
    fixWords(context, 'fewer-less', CATEGORY, 'warning', 'Fewer / less', [
      {
        pattern:
          /\bless\s+(?:people|persons|things|items|apples|books|minutes|days|dollars|errors|words)\b/gi,
        fix: (match) => `fewer ${match[0].trim().split(/\s+/).slice(1).join(' ')}`,
        note: 'Use "fewer" with countable nouns.',
      },
    ]),
);

/**
 * Where a pronoun is certainly the subject of the next verb. Elsewhere it may
 * not be: "does he have", "make it have", "he and she are", "one of you is".
 */
const CLAUSE_START = String.raw`(?<=(?:^|[.!?]\s+|\n\s*|\b(?:because|but|think|thinks|know|knows|says)\s+))`;

export const subjectVerbAgreementRule: Rule = defineRule(
  'subject-verb-agreement',
  CATEGORY,
  'error',
  'Subject–verb agreement',
  'The verb must agree with its subject in number and person.',
  (context) =>
    fixWords(context, 'subject-verb-agreement', CATEGORY, 'error', 'Subject–verb agreement', [
      {
        pattern: /\b(he|she|it)\s+don't\b/gi,
        fix: (match) => `${match[1]} doesn't`,
      },
      {
        pattern: new RegExp(String.raw`${CLAUSE_START}(he|she|it)\s+are\b`, 'gi'),
        fix: (match) => `${match[1]} is`,
      },
      {
        pattern: new RegExp(String.raw`${CLAUSE_START}(he|she|it)\s+have\b`, 'gi'),
        fix: (match) => `${match[1]} has`,
      },
      {
        pattern: /\b(they)\s+was\b/gi,
        fix: (match) => `${match[1]} were`,
      },
      {
        pattern: new RegExp(String.raw`${CLAUSE_START}(I|we|you|they)\s+is\b`, 'gi'),
        fix: (match) => {
          const subject = match[1] ?? '';
          return subject.toLowerCase() === 'i' ? 'I am' : `${subject} are`;
        },
      },
    ]),
);

export const thenThanRule: Rule = defineRule(
  'then-than',
  CATEGORY,
  'error',
  'Then / than',
  '"Than" is used for comparisons; "then" refers to time.',
  (context) =>
    fixWords(context, 'then-than', CATEGORY, 'error', 'Then / than', [
      {
        pattern: /\b(more|less|further|rather|other|better|worse)\s+then(?=\s+\w)/gi,
        fix: (match) => `${match[1]} than`,
        note: 'Use "than" for comparisons.',
      },
    ]),
);

export const adviceAdviseRule: Rule = defineRule(
  'advice-advise',
  CATEGORY,
  'warning',
  'Advice / advise',
  '"Advice" is a noun; "advise" is a verb.',
  (context) =>
    fixWords(context, 'advice-advise', CATEGORY, 'warning', 'Advice / advise', [
      {
        // The noun also comes before a pronoun: "any advice you give".
        pattern:
          /(?<=\b(?:I|we|they|you|to|please|can|could|will|would|should|must)\s+)advice(?=\s+(?:(?:me|him|her|them|us)\b|you(?:\s+(?:to|on|not|against|that)\b|[.!?])))/gi,
        fix: 'advise',
        note: 'Use the verb "advise" here.',
      },
      {
        pattern: /\b(some|my|your|the|good|bad)\s+advise\b/gi,
        fix: (match) => `${match[1]} advice`,
        note: 'Use the noun "advice" here.',
      },
    ]),
);

export const grammarRules: Rule[] = [
  repeatedWordRule,
  couldHaveRule,
  doubleNegativeRule,
  itsApostropheRule,
  theirThereTheyreRule,
  yourYoureRule,
  toTooRule,
  affectEffectRule,
  aLotRule,
  irregardlessRule,
  doubleComparativeRule,
  fewerLessRule,
  subjectVerbAgreementRule,
  thenThanRule,
  adviceAdviseRule,
];
