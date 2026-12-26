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
import { usageRules } from './usage';

export { grammarRules, styleRules, punctuationRules, capitalizationRules, usageRules };

/** Every rule written for the offline checker, in a stable order. The engine adds `usageRules`. */
export const allRules: Rule[] = [
  ...grammarRules,
  ...styleRules,
  ...punctuationRules,
  ...capitalizationRules,
];
