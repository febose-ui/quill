/** Test-only fixtures for the grammar-engine unit tests. */
import type { CheckContext, Issue, Rule } from '@quill/core';

/** Build an issue; `original` is derived from the text unless overridden. */
export function makeIssue(
  start: number,
  end: number,
  overrides: Partial<Issue> = {},
  text = 'abcdefghijklmnopqrstuvwxyz',
): Issue {
  return {
    ruleId: 'test-rule',
    category: 'style',
    severity: 'info',
    title: 'Test issue',
    message: 'A test issue.',
    start,
    end,
    original: text.slice(start, end),
    replacements: [],
    ...overrides,
  };
}

/** Build a rule that always reports a copy of the supplied issues. */
export function makeRule(id: string, found: Issue[]): Rule {
  return {
    id,
    category: 'style',
    severity: 'info',
    title: id,
    description: id,
    check: () => [...found],
  };
}

/** Build a minimal context with an inert personal dictionary. */
export function makeContext(text: string): CheckContext {
  return {
    text,
    locale: 'en-GB',
    personalDictionary: {
      has: () => false,
      add: () => undefined,
      remove: () => undefined,
      words: () => [],
    },
  };
}
