/**
 * @quill/core/engine — the real, fully offline checking engine.
 *
 * This module is the single assembly point for the merged rule-based modules:
 *
 *   - `@quill/core/spell`          (offline Hunspell spelling)
 *   - `@quill/core/grammar/engine` (deterministic rule orchestration)
 *   - `@quill/core/grammar/rules`  (grammar / punctuation / style / casing rules)
 *   - `@quill/core/readability`    (Flesch scores + hard-sentence issues)
 *   - `@quill/core/facade`         (combine + dedupe + sort + caching)
 *
 * Everything here is deterministic and local. There is no model, no AI seam
 * beyond `packages/core/ai/Provider.ts`, and no network code of any kind.
 *
 * NOTE TO THE LEAD: `packages/core/package.json` needs the export subpath
 *   "./engine": "./engine/index.ts"
 * so downstream packages can import `@quill/core/engine` outside this repo's
 * TypeScript/Vitest path aliases. This file intentionally does not touch it.
 */

import type { CheckContext, Checker, Issue, Locale, PersonalDictionary, Rule } from '@quill/core';
import { createSpellChecker, skippedSpans, type SpellingChecker } from '@quill/core/spell';
import { runRules } from '@quill/core/grammar/engine';
import { allRules, usageRules } from '@quill/core/grammar/rules';
import { analyzeReadability } from '@quill/core/readability';
import { createQuillCheck } from '@quill/core/facade';

export interface EngineOptions {
  /** Override the rule set (defaults to every shipped rule). */
  rules?: Rule[];
  /** Debounce delay forwarded to the facade/cache (only affects `request`). */
  debounceMs?: number;
}

const shippedRules: Rule[] = [...allRules, ...usageRules];

/** One speller per locale. Spelling is by far the most expensive module to
 * initialise, so it is created lazily and reused across every check. */
const spellers = new Map<Locale, SpellingChecker>();

function getSpeller(locale: Locale): SpellingChecker {
  const cached = spellers.get(locale);
  if (cached) return cached;
  const speller = createSpellChecker(locale);
  spellers.set(locale, speller);
  return speller;
}

/** Release every cached speller. The next check lazily rebuilds the one needed. */
export function disposeEngine(): void {
  for (const speller of spellers.values()) speller.dispose();
  spellers.clear();
}

function emptyDictionary(): PersonalDictionary {
  return {
    has: () => false,
    add: () => undefined,
    remove: () => undefined,
    words: () => [],
  };
}

/**
 * Run spell + grammar/style rules + readability through the facade for an
 * already-built {@link CheckContext}. The facade deduplicates and sorts the
 * combined issues; the returned array is safe for the caller to keep.
 */
export function runEngineCheck(context: CheckContext, options: EngineOptions = {}): Issue[] {
  const { checkSpelling, checkGrammar, checkStyle } = context.options ?? {};
  const isStyle = (rule: Rule) => rule.category === 'style' || rule.category === 'readability';
  // Injected rules always run: they receive the options and decide for themselves.
  const rules =
    options.rules ??
    shippedRules.filter((rule) => (isStyle(rule) ? checkStyle !== false : checkGrammar !== false));
  // The speller is memoised per locale; `check` honours `context.locale`, so a
  // checker bound to one locale also behaves correctly on a mixed context.
  const speller = getSpeller(context.locale);

  const facade = createQuillCheck({
    locale: context.locale,
    personalDictionary: context.personalDictionary,
    spell: (ctx) => (checkSpelling === false ? [] : speller.check(ctx)),
    grammar: (ctx) => {
      const issues = runRules(ctx, rules);
      if (options.rules) return issues;
      const skipped = skippedSpans(ctx.text);
      return issues.filter(
        (issue) => !skipped.some(([start, end]) => issue.start >= start && issue.end <= end),
      );
    },
    readability: (ctx) => (checkStyle === false ? [] : analyzeReadability(ctx.text).issues),
    debounceMs: options.debounceMs,
    options: context.options,
  });

  // `flush` is synchronous and always computes from a fresh facade cache, so
  // there is no debounce delay and no cross-call staleness.
  const { issues } = facade.flush(context.text);
  const isWord = (text: string) =>
    speller.check({ text, locale: context.locale, personalDictionary: context.personalDictionary })
      .length === 0;
  // "Fastly" is one mistake, not a spelling error and a grammar error.
  const grammar = issues.filter((issue) => issue.category === 'grammar');
  return issues.filter(
    (issue) =>
      // "ASAP" is an acronym; "IMPORTANT" is a word being shouted.
      (issue.ruleId !== 'all-caps-word' || isWord(issue.original.toLowerCase())) &&
      (issue.category !== 'spelling' ||
        !grammar.some(({ start, end }) => start <= issue.start && end >= issue.end)),
  );
}

/** Build a real {@link CheckContext} and run the full engine over `text`. */
export function checkText(
  text: string,
  locale: Locale,
  personalDictionary: PersonalDictionary,
): Issue[] {
  const context: CheckContext = { text, locale, personalDictionary };
  return runEngineCheck(context);
}

/**
 * Return a facade-backed {@link Checker} bound to a locale and personal
 * dictionary. It offers the debounced `request` API in addition to synchronous
 * `flush`, for consumers that drive checks through the `Checker` contract.
 */
export function createEngineChecker(
  locale: Locale = 'en-GB',
  personalDictionary: PersonalDictionary = emptyDictionary(),
  options: EngineOptions = {},
): Checker {
  const rules = options.rules ?? shippedRules;
  const speller = getSpeller(locale);
  return createQuillCheck({
    locale,
    personalDictionary,
    spell: (ctx) => speller.check(ctx),
    grammar: (ctx) => runRules(ctx, rules),
    readability: (ctx) => analyzeReadability(ctx.text).issues,
    debounceMs: options.debounceMs,
  });
}
