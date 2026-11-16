/**
 * Weak-verb and nominalisation rules: prefer a strong, direct verb over a
 * helper verb plus a noun or adjective.
 */

import type { Rule } from '@quill/core';
import { defineRule, fixWords, type WordFix } from './util';

const CATEGORY = 'style' as const;

const WEAK_VERB_FIXES: WordFix[] = [
  { pattern: /\bis\s+able\s+to\b/gi, fix: 'can' },
  { pattern: /\bare\s+able\s+to\b/gi, fix: 'can' },
  { pattern: /\bwas\s+able\s+to\b/gi, fix: 'could' },
  { pattern: /\bwere\s+able\s+to\b/gi, fix: 'could' },
  { pattern: /\bhas\s+the\s+ability\s+to\b/gi, fix: 'can' },
  { pattern: /\bhave\s+the\s+ability\s+to\b/gi, fix: 'can' },
  { pattern: /\bis\s+unable\s+to\b/gi, fix: 'cannot' },
  { pattern: /\bare\s+unable\s+to\b/gi, fix: 'cannot' },
  { pattern: /\bwas\s+unable\s+to\b/gi, fix: 'could not' },
  { pattern: /\bwere\s+unable\s+to\b/gi, fix: 'could not' },
  { pattern: /\bmake\s+an\s+attempt\s+to\b/gi, fix: 'try to' },
  { pattern: /\bmade\s+an\s+attempt\s+to\b/gi, fix: 'tried to' },
  { pattern: /\bcome\s+to\s+the\s+aid\s+of\b/gi, fix: 'help' },
  { pattern: /\bgive\s+help\s+to\b/gi, fix: 'help' },
];

export const weakVerbRule: Rule = defineRule(
  'weak-verb',
  CATEGORY,
  'suggestion',
  'Weak verb',
  'Flags helper-verb constructions such as "is able to" that can be replaced by a single verb.',
  (context) => fixWords(context, 'weak-verb', CATEGORY, 'suggestion', 'Weak verb', WEAK_VERB_FIXES),
);

const NOMINALISATION_FIXES: WordFix[] = [
  { pattern: /\bmake\s+a\s+decision\b/gi, fix: 'decide' },
  { pattern: /\bmade\s+a\s+decision\b/gi, fix: 'decided' },
  { pattern: /\bmake\s+an\s+attempt\b/gi, fix: 'try' },
  { pattern: /\bmade\s+an\s+attempt\b/gi, fix: 'tried' },
  { pattern: /\bgive\s+a\s+description\s+of\b/gi, fix: 'describe' },
  { pattern: /\bgave\s+a\s+description\s+of\b/gi, fix: 'described' },
  { pattern: /\bconduct\s+an\s+investigation\s+into\b/gi, fix: 'investigate' },
  { pattern: /\bconducted\s+an\s+investigation\s+into\b/gi, fix: 'investigated' },
  { pattern: /\bprovide\s+assistance\s+to\b/gi, fix: 'help' },
  { pattern: /\bprovided\s+assistance\s+to\b/gi, fix: 'helped' },
  { pattern: /\bhave\s+an\s+effect\s+on\b/gi, fix: 'affect' },
  { pattern: /\bhad\s+an\s+effect\s+on\b/gi, fix: 'affected' },
];

export const nominalizationRule: Rule = defineRule(
  'nominalization',
  CATEGORY,
  'suggestion',
  'Nominalisation',
  'Flags verb turned into a noun ("made a decision") where a direct verb is clearer.',
  (context) =>
    fixWords(
      context,
      'nominalization',
      CATEGORY,
      'suggestion',
      'Nominalisation',
      NOMINALISATION_FIXES,
    ),
);

export const weakVerbRules: Rule[] = [weakVerbRule, nominalizationRule];
