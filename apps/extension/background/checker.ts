/**
 * Local (offline) check seam for the MV3 background worker.
 *
 * This is wired to the real deterministic engine from `@quill/core/engine`:
 * offline spelling, grammar/style rules, readability and the combining facade.
 * It never loads a model and never touches the network. The expensive speller
 * is memoised per locale inside the engine module, so the background can check
 * every keystroke without re-parsing a dictionary each time.
 */
import type {
  CheckContext,
  CheckResult,
  Checker,
  Issue,
  Locale,
  PersonalDictionary,
} from '@quill/core';
import { checkText, runEngineCheck } from '@quill/core/engine';

export { checkText };

/** Run the real engine over a fully-built context (background message path). */
export function checkIssues(context: CheckContext): Issue[] {
  return runEngineCheck(context);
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
 * Convenience adapter implementing the public `Checker` interface, backed by
 * the real engine. The facade/cache lives inside `checkText`; this adapter only
 * supplies the locale and personal dictionary for each text.
 */
export function createLocalChecker(locale: Locale = 'en-GB'): Checker {
  const run = (text: string): CheckResult => ({
    text,
    issues: checkText(text, locale, emptyDictionary()),
  });

  return {
    request(text, onResult) {
      onResult(run(text));
    },
    flush: run,
    clear: () => undefined,
  };
}
