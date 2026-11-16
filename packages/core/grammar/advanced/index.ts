/**
 * Advanced, offline clarity / style rules for Quill.
 *
 * Import from `@quill/core/grammar/advanced`. Every rule is plain data (see the
 * `Rule` type in `@quill/core`) and depends only on shared contract types — no
 * model, no network, no sibling Wave 2 modules.
 */

import type { Rule } from '@quill/core';
import { wordinessRules } from './wordiness';
import { varietyRules } from './variety';
import { weakVerbRules } from './weakVerbs';
import { repetitionRules } from './repetition';
import { spellingRules } from './spellingConsistency';
import { vagueRules } from './vague';
import { nounClusterRules } from './nounClusters';

export {
  wordinessRules,
  varietyRules,
  weakVerbRules,
  repetitionRules,
  spellingRules,
  vagueRules,
  nounClusterRules,
};

export { redundantPhraseRule, wordyPhraseRule } from './wordiness';
export { sentenceLengthVarietyRule, overlongSentenceRule } from './variety';
export { weakVerbRule, nominalizationRule } from './weakVerbs';
export { vocabularyRepetitionRule, repeatedSentenceOpeningRule } from './repetition';
export { ukUsSpellingRule, mixedSpellingRule } from './spellingConsistency';
export { vagueNounRule, emptyFillerRule } from './vague';
export { nounClusterRule, nounOfChainRule } from './nounClusters';

/** Every advanced rule Quill ships, in a stable order. */
export const advancedRules: Rule[] = [
  ...wordinessRules,
  ...varietyRules,
  ...weakVerbRules,
  ...repetitionRules,
  ...spellingRules,
  ...vagueRules,
  ...nounClusterRules,
];
