/**
 * Shared helpers for the declarative grammar / style rules.
 *
 * Rules are plain data (see the `Rule` type in `@quill/core`): they inspect a
 * `CheckContext` and return `Issue[]`. Everything here is deterministic and
 * local — no model, no network, no side effects.
 */

import type { Category, CheckContext, Issue, Replacement, Rule, Severity } from '@quill/core';

/** A half-open range into the checked text. */
export interface TextRange {
  start: number;
  end: number;
}

/**
 * Build an `Issue`, deriving `original` directly from the source text so the
 * contract `issue.original === text.slice(start, end)` always holds.
 */
export function makeIssue(
  ruleId: string,
  category: Category,
  severity: Severity,
  title: string,
  message: string,
  start: number,
  end: number,
  text: string,
  replacements: Replacement[] = [],
): Issue {
  return {
    ruleId,
    category,
    severity,
    title,
    message,
    start,
    end,
    original: text.slice(start, end),
    replacements,
  };
}

/** Small convenience for a single accept-able fix. */
export function replacement(value: string, label?: string): Replacement {
  return label === undefined ? { value } : { value, label };
}

/** Create a `Rule` with less boilerplate. */
export function defineRule(
  id: string,
  category: Category,
  severity: Severity,
  title: string,
  description: string,
  check: (context: CheckContext) => Issue[],
): Rule {
  return { id, category, severity, title, description, check };
}

/** Force a regular expression to be global so it can be used with `matchAll`. */
export function globalRegex(regex: RegExp): RegExp {
  return regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
}

/**
 * Iterate the matches of `regex` and turn each into an issue via `build`.
 * Returning `null` from `build` skips that match.
 */
export function scanAsIssues(
  text: string,
  regex: RegExp,
  build: (match: RegExpMatchArray, text: string) => Issue | null,
): Issue[] {
  const issues: Issue[] = [];
  for (const match of text.matchAll(globalRegex(regex))) {
    const issue = build(match, text);
    if (issue !== null) {
      issues.push(issue);
    }
  }
  return issues.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * A word (or phrase) that should be replaced. The match is the text the
 * `Issue` will cover; `fix` produces the replacement value.
 */
export interface WordFix {
  pattern: RegExp;
  fix: string | ((match: RegExpMatchArray) => string);
  note?: string;
}

/** Run a set of word/phrase replacements and return the resulting issues. */
export function fixWords(
  context: CheckContext,
  ruleId: string,
  category: Category,
  severity: Severity,
  title: string,
  fixes: WordFix[],
): Issue[] {
  const issues: Issue[] = [];
  for (const { pattern, fix, note } of fixes) {
    for (const match of context.text.matchAll(globalRegex(pattern))) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const value = typeof fix === 'function' ? fix(match) : fix;
      const message = note ?? `Consider using "${value}" instead of "${match[0]}".`;
      issues.push(
        makeIssue(ruleId, category, severity, title, message, start, end, context.text, [
          replacement(value),
        ]),
      );
    }
  }
  return issues.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Flag every match of the given patterns with no automatic replacement. */
export function flagPattern(
  context: CheckContext,
  ruleId: string,
  category: Category,
  severity: Severity,
  title: string,
  message: string,
  patterns: RegExp[],
): Issue[] {
  const issues: Issue[] = [];
  for (const pattern of patterns) {
    for (const match of context.text.matchAll(globalRegex(pattern))) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      issues.push(makeIssue(ruleId, category, severity, title, message, start, end, context.text));
    }
  }
  return issues.sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Words ending in one of these tokens do not end a sentence when followed by
 * a dot (e.g. "Mr. Smith"). Kept in sync with the readability splitter so both
 * sentence detectors agree on where a sentence ends (BUGS-core-algorithms 8).
 */
const SENTENCE_ABBREVIATIONS: ReadonlySet<string> = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'vs',
  'etc',
  'cf',
  'fig',
  'no',
  'inc',
  'ltd',
  'co',
  'dept',
  'approx',
  'est',
  'min',
  'max',
  'hr',
  'hrs',
  'sec',
  'secs',
  'ft',
  'in',
  'eg',
  'ie',
  'am',
  'pm',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  // Compact forms of common dotted abbreviations/initialisms.
  'usa',
  'uk',
  'phd',
]);

/** True for a dotted initialism such as "U.S.A" or "U.K" (no trailing dot). */
export function isDottedInitialism(token: string): boolean {
  const parts = token.split('.');
  return parts.length > 1 && parts.every((part) => /^[A-Za-z]$/.test(part));
}

/** True when the `.` at `dotIndex` belongs to an abbreviation, not a sentence. */
export function isAbbreviationDot(text: string, dotIndex: number): boolean {
  if (text.charAt(dotIndex) !== '.') return false;
  const match = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(
    text.slice(Math.max(0, dotIndex - 40), dotIndex),
  );
  const token = (match?.[1] ?? '').toLowerCase();
  if (token === '') return false;
  if (isDottedInitialism(token)) return true;
  return SENTENCE_ABBREVIATIONS.has(token) || SENTENCE_ABBREVIATIONS.has(token.replace(/\./g, ''));
}

/**
 * Split text into sentence-sized ranges. A dot is a terminator only when it is
 * not part of an abbreviation, a dotted initialism, an initial, a decimal, or
 * a word followed by a lowercase letter. This mirrors the readability
 * splitter's canonical behaviour without importing across folders. Ranges
 * exclude leading and trailing whitespace.
 */
export function sentenceRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  const length = text.length;
  let start = 0;
  let index = 0;

  const append = (rawStart: number, rawEnd: number): void => {
    let from = rawStart;
    let to = rawEnd;
    while (from < to && /\s/.test(text.charAt(from))) from++;
    while (to > from && /\s/.test(text.charAt(to - 1))) to--;
    if (from < to) ranges.push({ start: from, end: to });
  };

  while (index < length) {
    const character = text.charAt(index);
    if (character === '.' || character === '!' || character === '?') {
      let after = index + 1;
      while (after < length && /[.!?]/.test(text.charAt(after))) {
        after++;
      }

      let isBoundary = character !== '.';
      if (character === '.') {
        // Only the last word matters; scanning all of the text made long documents slow.
        const before = text.slice(Math.max(0, index - 40), index);
        const match = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(before);
        const token = (match?.[1] ?? '').toLowerCase();
        const compact = token.replace(/\./g, '');
        const previous = index > 0 ? text.charAt(index - 1) : '';
        const next = after < length ? text.charAt(after) : '';

        const isInitial = token.length === 1;
        const isAbbreviation =
          isDottedInitialism(token) ||
          SENTENCE_ABBREVIATIONS.has(token) ||
          SENTENCE_ABBREVIATIONS.has(compact);
        const isDecimal = /\d/.test(previous) && /\d/.test(next);
        const followedByLower = /[a-z]/.test(next);
        isBoundary = !isInitial && !isAbbreviation && !isDecimal && !followedByLower;
      }

      const nextCharacter = after < length ? text.charAt(after) : '';
      if (nextCharacter !== '' && !/\s/.test(nextCharacter)) {
        isBoundary = false;
      }

      if (isBoundary) {
        append(start, after);
        start = after;
      }
      index = after;
      continue;
    }
    index++;
  }

  append(start, length);
  return ranges;
}

/**
 * Word tokens that keep internal apostrophes, hyphens and decimal points
 * together, so "don't", "state-of-the-art" and "3.14" each count as one word
 * (BUGS-core-algorithms 7). Unicode-aware so accented/non-Latin text is not
 * fragmented or dropped.
 */
const WORD_TOKEN_PATTERN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*(?:\.[\p{N}]+)*/gu;

/** Count word-like tokens in a piece of text. */
export function wordCount(text: string): number {
  return (text.match(WORD_TOKEN_PATTERN) ?? []).length;
}
