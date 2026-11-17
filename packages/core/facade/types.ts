/**
 * Public option and result types for the Quill facade.
 *
 * The facade is the single integration point the lead wires into the extension
 * and the Mac app. It is dependency-injected: the real spell / grammar /
 * readability implementations are supplied as plain functions, so this module
 * compiles and works (returning no issues) before those sub-systems land.
 */
import type {
  CheckContext,
  CheckResult,
  Checker,
  Issue,
  Locale,
  PersonalDictionary,
} from '@quill/core';

/** A check function injected into the facade. Returns the issues it finds. */
export type InjectedChecker = (ctx: CheckContext) => Issue[];

/** Integration options for {@link createQuillCheck}. All fields are optional. */
export interface QuillCheckOptions {
  /** Dictionary variant placed in every {@link CheckContext}. Defaults to 'en-GB'. */
  locale?: Locale;
  /** Personal word list placed in every {@link CheckContext}. */
  personalDictionary?: PersonalDictionary;
  /** Spelling checker. Defaults to a no-op returning `[]`. */
  spell?: InjectedChecker;
  /** Grammar checker. Defaults to a no-op returning `[]`. */
  grammar?: InjectedChecker;
  /** Readability checker. Defaults to a no-op returning `[]`. */
  readability?: InjectedChecker;
  /** Debounce delay forwarded to the caching {@link Checker}. */
  debounceMs?: number;
  /** Feature flags / per-rule tuning placed in every {@link CheckContext}. */
  options?: CheckContext['options'];
}

/** The result produced by the facade's debounced checker. */
export type QuillCheckResult = CheckResult;

/** The checker returned by the facade (request / flush / clear). */
export type QuillChecker = Checker;
