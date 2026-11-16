/**
 * Local (offline) check seam for the MV3 background worker.
 *
 * This is intentionally a placeholder: it never loads a model, never calls the
 * network, and always reports zero issues. The lead wires the real
 * deterministic rule engine (spell + grammar + readability + cache) in later.
 * Keeping the seam here means the background can already honour the full
 * message contract while the rule subsystems are being written in parallel.
 */
import type {
  CheckContext,
  CheckResult,
  Checker,
  Issue,
  Locale,
  PersonalDictionary,
} from '@quill/core';

/** Returns no issues yet. Replace the body when the real engine is wired in. */
export function checkIssues(_context: CheckContext): Issue[] {
  return [];
}

/** Checker-shaped function used by the background message router. */
export function check(context: CheckContext): CheckResult {
  return { text: context.text, issues: checkIssues(context) };
}

/** A read-only personal dictionary: ADD_WORD is persisted by the background. */
function emptyDictionary(): PersonalDictionary {
  return {
    has: () => false,
    add: () => undefined,
    remove: () => undefined,
    words: () => [],
  };
}

/**
 * Convenience adapter implementing the public `Checker` interface. It is
 * synchronous today (the real debounce/cache comes from the core facade).
 */
export function createLocalChecker(locale: Locale = 'en-GB'): Checker {
  const run = (text: string): CheckResult =>
    check({ text, locale, personalDictionary: emptyDictionary() });

  return {
    request(text, onResult) {
      onResult(run(text));
    },
    flush: run,
    // Nothing is cached yet, so there is nothing to drop.
    clear: () => undefined,
  };
}
