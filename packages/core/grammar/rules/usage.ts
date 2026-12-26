/**
 * Word choice, agreement and sound-alike mistakes ("please advice me").
 *
 * The patterns are the ones the desktop engine uses, so both checkers give the
 * same answer. They are plain data with no dependency on the engine itself.
 * `basics.ts` adds what the engine finds by other means.
 */
import type { Rule } from '@quill/core';
import { USAGE_RULES } from '../../../engine/src/rules/usage-rules';
import type { PatternRule } from '../../../engine/src/rules/pattern-rule';
import { BASIC_RULES } from './basics';
import { defineRule, makeIssue, replacement } from './util';

function toRule({ id, pattern, title, message, replacements, when }: PatternRule): Rule {
  const ruleId = id.toLowerCase().replace(/_/g, '-');
  const describe = (match: string) => (typeof message === 'function' ? message(match) : message);
  return defineRule(ruleId, 'grammar', 'warning', title, describe(''), ({ text }) => {
    if (when && !when({ text })) return [];
    return [...text.matchAll(pattern)].map((match) => {
      const [found, ...groups] = match;
      const fixes = replacements(found, groups as Parameters<typeof replacements>[1]);
      return makeIssue(
        ruleId,
        'grammar',
        'warning',
        title,
        describe(found),
        match.index,
        match.index + found.length,
        text,
        fixes.map((fix) => replacement(fix, fix)),
      );
    });
  });
}

export const usageRules: Rule[] = [...USAGE_RULES, ...BASIC_RULES].map(toRule);
