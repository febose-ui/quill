import type { CheckContext, Issue, Locale, PersonalDictionary, Replacement } from '@quill/core';
import nspell from 'nspell';
import enGbAff from 'dictionary-en-gb/index.aff?raw';
import enGbDic from 'dictionary-en-gb/index.dic?raw';
import enUsAff from 'dictionary-en-us/index.aff?raw';
import enUsDic from 'dictionary-en-us/index.dic?raw';

/** Public surface of the offline spelling sub-system (SPEC section 5). */
export interface SpellingChecker {
  checkWord(word: string): boolean;
  suggest(word: string): string[];
  check(context: CheckContext): Issue[];
  dispose(): void;
}

/** The small part of the hunspell engine this module relies on. */
interface Speller {
  correct(word: string): boolean;
  suggest(word: string): string[];
}

const DEFAULT_LOCALE: Locale = 'en-GB';
const MAX_SUGGESTIONS = 8;

/**
 * nspell's suggestion engine is super-linear in the length of the word and can
 * exhaust the JS heap on a long, unknown token (e.g. a pasted hash or base64
 * blob). `check()` is on the per-keystroke path, so never call `suggest()` for
 * tokens above this bound. The misspelling is still reported, just without an
 * (unusable) replacement list.
 */
const MAX_SUGGEST_WORD_LENGTH = 64;

/**
 * Dictionaries are static, bundled text: no runtime loader and no I/O of any
 * kind. Vite and Vitest turn each `?raw` import into a plain string.
 */
const DICTIONARY_TEXT: Record<Locale, { aff: string; dic: string }> = {
  'en-GB': { aff: enGbAff, dic: enGbDic },
  'en-US': { aff: enUsAff, dic: enUsDic },
};

/** One engine instance per locale is shared by every checker. */
const spellers = new Map<Locale, Speller>();

function normaliseLocale(locale: Locale | undefined): Locale {
  return locale === 'en-US' ? 'en-US' : 'en-GB';
}

function getSpeller(locale: Locale): Speller {
  const key = normaliseLocale(locale);
  const cached = spellers.get(key);
  if (cached) return cached;

  let speller: Speller;
  try {
    const { aff, dic } = DICTIONARY_TEXT[key];
    speller = nspell(aff, dic);
  } catch {
    // A checker must never throw; an unparseable dictionary simply accepts
    // every word and offers no fixes. Real dictionaries make this unreachable.
    speller = { correct: () => true, suggest: () => [] };
  }
  spellers.set(key, speller);
  return speller;
}

/** Letters (plus internal apostrophes) form a word; digits are left alone. */
const WORD_PATTERN = /[\p{L}]+(?:['’][\p{L}]+)*/gu;

function isPersonalWord(word: string, personal: PersonalDictionary | undefined): boolean {
  if (!personal || typeof personal.has !== 'function') return false;
  try {
    const lower = word.toLowerCase();
    const capitalised = lower.charAt(0).toUpperCase() + lower.slice(1);
    return (
      personal.has(word) ||
      (lower !== word && personal.has(lower)) ||
      (capitalised !== word && personal.has(capitalised))
    );
  } catch {
    return false;
  }
}

function suggestionValues(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const values: string[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string' && entry.length > 0 && !values.includes(entry)) {
      values.push(entry);
    }
    if (values.length >= MAX_SUGGESTIONS) break;
  }
  return values;
}

/**
 * Create a spelling checker bound to one dictionary variant.
 *
 * `check` honours the locale carried by the context when it is one of the two
 * supported variants, so a single checker can be reused for mixed contexts.
 */
export function createSpellChecker(locale?: Locale): SpellingChecker {
  const boundLocale = normaliseLocale(locale ?? DEFAULT_LOCALE);

  const checker: SpellingChecker = {
    checkWord(word) {
      if (typeof word !== 'string' || word.length === 0) return false;
      try {
        return getSpeller(boundLocale).correct(word) === true;
      } catch {
        return false;
      }
    },

    suggest(word) {
      if (typeof word !== 'string' || word.length === 0) return [];
      if (word.length > MAX_SUGGEST_WORD_LENGTH) return [];
      try {
        return suggestionValues(getSpeller(boundLocale).suggest(word));
      } catch {
        return [];
      }
    },

    check(context) {
      const text = typeof context?.text === 'string' ? context.text : '';
      if (text.length === 0) return [];

      const activeLocale = normaliseLocale(context?.locale ?? boundLocale);
      const speller = getSpeller(activeLocale);
      const personal = context?.personalDictionary;
      const issues: Issue[] = [];

      for (const match of text.matchAll(WORD_PATTERN)) {
        const word = match[0] ?? '';
        if (word.length === 0 || isPersonalWord(word, personal)) continue;

        const start = match.index ?? 0;
        const end = start + word.length;

        let correct = true;
        let rawSuggestions: unknown = [];
        try {
          correct = speller.correct(word) === true;
          // Guard the expensive path: a long unknown token is still reported as
          // a misspelling, but we skip suggestion generation to avoid an OOM.
          if (!correct && word.length <= MAX_SUGGEST_WORD_LENGTH) {
            rawSuggestions = speller.suggest(word);
          }
        } catch {
          correct = true;
        }
        if (correct) continue;

        const replacements: Replacement[] = suggestionValues(rawSuggestions).map((value) => ({
          value,
          label: value,
        }));

        issues.push({
          ruleId: 'spelling',
          category: 'spelling',
          severity: 'error',
          title: 'Possible spelling mistake',
          message: `The word "${word}" may be misspelled.`,
          start,
          end,
          original: text.slice(start, end),
          replacements,
        });
      }

      return issues;
    },

    dispose() {
      // Release every cached engine instance; the next call lazily rebuilds it
      // from the same bundled strings, so checkers stay usable afterwards.
      spellers.clear();
    },
  };

  return checker;
}
