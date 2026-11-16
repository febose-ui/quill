/**
 * Shared contract types for Quill.
 *
 * This file is OWNED BY THE LEAD ENGINEER. Do not edit it.
 * Every package imports these types so components written by different agents
 * interlock without importing each other's in-progress code.
 */

/** Dictionary variants supported by the offline spell checker. */
export type Locale = 'en-GB' | 'en-US';

/** How strongly an issue should be surfaced to the user. */
export type Severity = 'error' | 'warning' | 'suggestion' | 'info';

/** Broad classification used to group and filter issues in the UI. */
export type Category =
  'spelling' | 'grammar' | 'style' | 'punctuation' | 'capitalization' | 'readability';

/** A single accept-able alternative for an issue. */
export interface Replacement {
  /** The exact replacement text to insert. */
  value: string;
  /** Optional human-friendly label shown in a suggestion card. */
  label?: string;
}

/**
 * One problem found in a piece of text.
 * Offsets are absolute (0-based, inclusive start / exclusive end) into
 * `CheckContext.text`.
 */
export interface Issue {
  /** Stable identifier of the rule that produced the issue, e.g. "repeated-word". */
  ruleId: string;
  category: Category;
  severity: Severity;
  /** Short summary, e.g. "Repeated word". */
  title: string;
  /** Explanation shown in a suggestion card. */
  message: string;
  start: number;
  end: number;
  /** Exact source text covered by [start, end). */
  original: string;
  /** Zero or more fixes; empty means the issue is informational only. */
  replacements: Replacement[];
}

/** A simple, serialisable personal word list. */
export interface PersonalDictionary {
  has(word: string): boolean;
  add(word: string): void;
  remove(word: string): void;
  words(): string[];
}

/** Everything a checker needs to analyse one piece of text. */
export interface CheckContext {
  text: string;
  locale: Locale;
  personalDictionary: PersonalDictionary;
  /** Feature flags / per-rule tuning. Checkers must ignore unknown keys. */
  options?: Record<string, unknown>;
}

/** The normal output of any checker or of the whole engine. */
export interface CheckResult {
  text: string;
  issues: Issue[];
}

/** Declarative rule used by the grammar/style rule engine. */
export interface Rule {
  id: string;
  category: Category;
  severity: Severity;
  /** Short human-readable name. */
  title: string;
  /** Longer description of what the rule catches. */
  description: string;
  /** Analyse text and return the issues this rule finds. */
  check(context: CheckContext): Issue[];
}

/** A debounced checker with incremental / cached behaviour. */
export interface Checker {
  /** Schedule a check; the newest request wins. */
  request(text: string, onResult: (result: CheckResult) => void): void;
  /** Force an immediate check and return the result. */
  flush(text: string): CheckResult;
  /** Drop all cached state. */
  clear(): void;
}
