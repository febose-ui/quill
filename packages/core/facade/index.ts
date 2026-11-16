/**
 * Quill core facade.
 *
 * Exposes a single {@link createQuillCheck} factory that combines injected
 * spelling / grammar / readability checkers into one deduplicated, sorted
 * result and wraps it in the caching, debouncing {@link Checker} from
 * `@quill/core/cache`. No AI or model code lives here.
 */
import type { CheckContext, Checker, Issue, Locale, PersonalDictionary } from '@quill/core';
import { createChecker, type CheckFunction } from '@quill/core/cache';
import { combineIssues } from './combine';
import type { InjectedChecker, QuillCheckOptions } from './types';

export { combineIssues, issueIdentity } from './combine';
export type { InjectedChecker, QuillCheckOptions, QuillCheckResult, QuillChecker } from './types';

const DEFAULT_LOCALE: Locale = 'en-GB';

/** Default injected checker: contributes no issues. */
const NOOP: InjectedChecker = () => [];

/** A minimal in-memory personal dictionary used when none is injected. */
function createDefaultPersonalDictionary(): PersonalDictionary {
  const words = new Set<string>();
  return {
    has: (word) => words.has(word),
    add: (word) => {
      words.add(word);
    },
    remove: (word) => {
      words.delete(word);
    },
    words: () => [...words],
  };
}

/** Run one injected checker defensively; a failing checker contributes nothing. */
function runChecker(checker: InjectedChecker, ctx: CheckContext): Issue[] {
  try {
    const result = checker(ctx);
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

/**
 * Build the integration-ready Quill checker.
 *
 * Every option is optional: missing checkers default to no-ops, so the facade
 * is usable before the real sub-systems are available. The returned checker
 * exposes `request`, `flush` and `clear`.
 */
export function createQuillCheck(options: QuillCheckOptions = {}): Checker {
  const {
    locale = DEFAULT_LOCALE,
    personalDictionary = createDefaultPersonalDictionary(),
    spell = NOOP,
    grammar = NOOP,
    readability = NOOP,
    debounceMs,
    options: checkOptions,
  } = options;

  const check: CheckFunction = (text) => {
    const ctx: CheckContext = { text, locale, personalDictionary, options: checkOptions };
    return combineIssues(
      runChecker(spell, ctx),
      runChecker(grammar, ctx),
      runChecker(readability, ctx),
    );
  };

  return createChecker(check, {
    debounceMs,
    // A dictionary or locale change alters the cached checker state. Folding
    // both into the cache key invalidates old results without needing callers
    // to remember to invoke clear().
    cacheKey: () => {
      let words = '';
      try {
        words = personalDictionary.words().join('\u0000');
      } catch {
        // A broken injected dictionary must not break checking.
      }
      return `${locale}\u0000${words}`;
    },
  });
}
