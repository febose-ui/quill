import type { CheckContext, Issue, Locale, PersonalDictionary, Replacement } from '@quill/core';
import nspell from 'nspell';
import { isForeignLine } from './foreignText';
import { variantSuggestion } from './variants';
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

/** Links, addresses, file paths and code: never prose to correct. */
const NOT_PROSE =
  /```[\s\S]*?```|`[^`\n]+`|\b(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|(?:\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)+\.\w+|\b[\w-]+\.(?:com|org|net|io|js|ts|tsx|py|json|md|html|css|pdf|docx?)\b/gu;

const LATIN_ABBREVIATIONS = new Set(['et', 'al', 'ibid', 'viz']);
/** Everyday words that the bundled dictionaries are too old to know. */
const MODERN_WORDS = new Set(
  (
    'repot repots repotted repotting matcha burrata ramen gyoza airfryer athleisure situationship situationships doomscrolling ' +
    'agentic powerbank tbsp tsp ' +
    'ok wifi sms lol omg btw fyi signup signups livestream livestreams livestreamed livestreaming ' +
    'vlog vlogs vlogger vloggers unfollow unfollowed dropdown dropdowns onboarding kombucha ' +
    'sudoku ebook ebooks dataset datasets backend frontend todo todos ensuite staycation ' +
    'staycations covid coronavirus lockdown lockdowns skillset skillsets walkthrough ' +
    'walkthroughs roadmap roadmaps standup standups coworking eco upcycle upcycled upcycling ' +
    'rebrand rebranded rebranding influencer influencers cyberbullying cybersecurity fintech ' +
    'blockchain crypto chatbot chatbots deadlift deadlifts pixelated autocorrect autocorrected ' +
    'autocomplete clickbait bingeing mums yay aww haha hahaha ' +
    'adapter adapters dev devs repo repos config configs webview webviews worktree worktrees ' +
    'dedupe deduped toolchain toolchains tsconfig localhost async enum stdin stdout ' +
    'codebase codebases monorepo monorepos subagent subagents apis cli sdk json yaml ' +
    'textarea textareas iframe iframes debounce debounced debouncing whitespace allowlist ' +
    'allowlists viewport viewports renderer renderers lockfile lockfiles npm pnpm eval evals ' +
    'humanize typecheck dialogs'
  ).split(' '),
);
const NAME_PARTICLE = /^(?:da|das|de|del|della|den|der|di|do|dos|du|el|la|le|van|von)$/;

type Span = readonly [start: number, end: number];

/** Parts of `text` that are not English prose: links, code, other languages. */
export function skippedSpans(text: string): Span[] {
  const spans: Span[] = [];
  for (const match of text.matchAll(NOT_PROSE)) {
    spans.push([match.index, match.index + match[0].length]);
  }
  for (const line of text.matchAll(/[^\n]+/g)) {
    if (isForeignLine(line[0])) spans.push([line.index, line.index + line[0].length]);
  }
  return spans;
}

/** Regular endings put on irregular words: the nearest dictionary word is never the one meant. */
const IRREGULAR: Record<string, string> = {
  teached: 'taught',
  catched: 'caught',
  thinked: 'thought',
  goed: 'went',
  runned: 'ran',
  writed: 'wrote',
  falled: 'fell',
  maked: 'made',
  feeled: 'felt',
  bringed: 'brought',
  buyed: 'bought',
  eated: 'ate',
  drinked: 'drank',
  speaked: 'spoke',
  sleeped: 'slept',
  gived: 'gave',
  taked: 'took',
  comed: 'came',
  knowed: 'knew',
  getted: 'got',
  sended: 'sent',
  spended: 'spent',
  losed: 'lost',
  meeted: 'met',
  keeped: 'kept',
  telled: 'told',
  selled: 'sold',
  finded: 'found',
  breaked: 'broke',
  choosed: 'chose',
  drived: 'drove',
  growed: 'grew',
  hurted: 'hurt',
  rided: 'rode',
  sitted: 'sat',
  standed: 'stood',
  stealed: 'stole',
  swimmed: 'swam',
  throwed: 'threw',
  weared: 'wore',
  winned: 'won',
  layed: 'laid',
  womans: 'women',
  childs: 'children',
  childrens: 'children',
  sheeps: 'sheep',
  tooths: 'teeth',
};

/**
 * Real words one common slip away: a double letter missed or added ("realy"),
 * or two letters swapped ("teh"). The dictionary engine ranks by distance
 * and never offers "the" for "teh".
 */
function slipFixes(word: string, speller: Speller): string[] {
  if (word.length > MAX_SUGGEST_WORD_LENGTH) return [];
  const lower = word.toLowerCase();
  const irregular = Object.hasOwn(IRREGULAR, lower) ? IRREGULAR[lower] : undefined;
  const candidates = new Set<string>(irregular ? [irregular] : []);
  for (let i = 0; i < lower.length; i++) {
    const [head, letter, next] = [lower.slice(0, i), lower.charAt(i), lower.charAt(i + 1)];
    candidates.add(head + letter + letter + lower.slice(i + 1));
    if (letter === next) candidates.add(head + lower.slice(i + 1));
  }
  for (let i = 1; i < lower.length; i++) {
    candidates.add(
      lower.slice(0, i - 1) + lower.charAt(i) + lower.charAt(i - 1) + lower.slice(i + 1),
    );
  }
  candidates.delete(lower);
  const capitalised = /^\p{Lu}/u.test(word);
  return [...candidates]
    .filter((candidate) => speller.correct(candidate))
    .map((fix) => (capitalised ? fix.charAt(0).toUpperCase() + fix.slice(1) : fix));
}

/** Whether an unknown word is a name, identifier or accented spelling. */
function isNotAMistake(text: string, start: number, word: string, speller: Speller): boolean {
  if (LATIN_ABBREVIATIONS.has(word) || MODERN_WORDS.has(word.toLowerCase())) return true;
  if (/^[a-z]+[A-Z]/.test(word)) return true;
  // "SSO" among ordinary words is an acronym; inside a line of capitals it may be a typo.
  if (/^[A-Z]{2,5}$/.test(word)) {
    const before = /([A-Za-z]+)[^A-Za-z]*$/.exec(text.slice(Math.max(0, start - 40), start))?.[1];
    const after = /^[^A-Za-z]*([A-Za-z]+)/.exec(text.slice(start + word.length).slice(0, 40))?.[1];
    if (![before, after].some((near) => near && /^[A-Z]{2,}$/.test(near))) return true;
  }
  if (NAME_PARTICLE.test(word)) {
    const before = /\p{Lu}[\p{L}'’-]*\s+(?:\p{Ll}{2,3}\s+)?$/u.test(
      text.slice(0, start).slice(-60),
    );
    const after = /^\s+(?:\p{Ll}{2,3}\s+)?\p{Lu}/u.test(
      text.slice(start + word.length, start + word.length + 20),
    );
    if (before && after) return true;
  }
  const plain = word.normalize('NFD').replace(/\p{M}/gu, '');
  return plain !== word && speller.correct(plain);
}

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
        const speller = getSpeller(boundLocale);
        const variant = variantSuggestion(word, boundLocale, (candidate) =>
          speller.correct(candidate),
        );
        const rest = suggestionValues(speller.suggest(word));
        return variant ? suggestionValues([variant, ...rest]) : rest;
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
      const skipped = skippedSpans(text);

      for (const match of text.matchAll(WORD_PATTERN)) {
        const word = match[0] ?? '';
        if (word.length === 0 || isPersonalWord(word, personal)) continue;

        const start = match.index ?? 0;
        const end = start + word.length;
        if (skipped.some(([from, to]) => start < to && end > from)) continue;

        let correct = true;
        let rawSuggestions: unknown = [];
        try {
          correct = speller.correct(word) === true || isNotAMistake(text, start, word, speller);
          // Guard the expensive path: a long unknown token is still reported as
          // a misspelling, but we skip suggestion generation to avoid an OOM.
          if (!correct && word.length <= MAX_SUGGEST_WORD_LENGTH) {
            rawSuggestions = speller.suggest(word);
          }
        } catch {
          correct = true;
        }
        if (correct) continue;

        const slips = slipFixes(word, speller);
        // A capitalised word is a name unless it is plainly a slip of the keys.
        if (/^\p{Lu}/u.test(word) && slips.length === 0) continue;
        const variant = variantSuggestion(word, activeLocale, (candidate) =>
          speller.correct(candidate),
        );
        const suggestions = suggestionValues(
          (variant ? [variant] : []).concat(
            slips,
            Array.isArray(rawSuggestions) ? rawSuggestions : [],
          ),
        );

        const replacements: Replacement[] = suggestions.map((value) => ({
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
