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
 * Split text into sentence-sized ranges. A sentence ends at `.`, `!` or `?`
 * when followed by whitespace or the end of the text. Ranges exclude leading
 * and trailing whitespace.
 */
export function sentenceRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  let start = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (start < 0 && !/\s/.test(ch)) {
      start = i;
    }
    if (ch === '.' || ch === '!' || ch === '?') {
      const next = text[i + 1];
      if (next === undefined || /\s/.test(next)) {
        if (start >= 0) {
          let end = i + 1;
          while (end < text.length && /[.!?]/.test(text[end] ?? '')) {
            end += 1;
          }
          ranges.push({ start, end });
          start = -1;
        }
      }
    }
  }

  if (start >= 0) {
    let end = text.length;
    while (end > start && /\s/.test(text[end - 1] ?? '')) {
      end -= 1;
    }
    if (end > start) {
      ranges.push({ start, end });
    }
  }

  return ranges;
}

/** Count word-like tokens in a piece of text. */
export function wordCount(text: string): number {
  return (text.match(/\b\w+\b/g) ?? []).length;
}
