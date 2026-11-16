/**
 * Public entry point for the offline grammar / style rules.
 *
 * Import from `@quill/core/grammar/rules`. All rules are plain data, so this
 * module has no runtime dependency on the rule engine.
 */

import type { Rule } from '@quill/core';
import { capitalizationRules } from './capitalization';
import { grammarRules } from './grammar';
import { punctuationRules } from './punctuation';
import { styleRules } from './style';

export { grammarRules, styleRules, punctuationRules, capitalizationRules };

/** Every rule Quill ships, in a stable order. */
export const allRules: Rule[] = [
  ...grammarRules,
  ...styleRules,
  ...punctuationRules,
  ...capitalizationRules,
];
