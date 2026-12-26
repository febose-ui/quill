/**
 * Message contract between the extension's content scripts / UI and its
 * background service worker. OWNED BY THE LEAD ENGINEER - do not edit.
 * All messages are local (chrome.runtime); nothing leaves the browser.
 */
import type { AnalyticsSummary, InsightsPayload, Issue, Locale, WritingGoals } from '@quill/core';

export interface Settings {
  enabled: boolean;
  locale: Locale;
  personalDictionary: string[];
  showUnderlines: boolean;
  checkGrammar: boolean;
  checkSpelling: boolean;
  checkStyle: boolean;
  /** Optional so older stored settings remain valid; use `?? DEFAULT_GOALS`. */
  goals?: WritingGoals;
  /** Rule IDs the user suppressed everywhere. Optional for older stored data. */
  ignoredRules?: string[];
}

export const DEFAULT_GOALS: WritingGoals = {
  formality: 'neutral',
  audience: 'general',
  domain: 'general',
  intent: 'inform',
  tone: 'general',
  dailyWordGoal: 1000,
};

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  locale: 'en-GB',
  personalDictionary: [],
  showUnderlines: true,
  checkGrammar: true,
  checkSpelling: true,
  checkStyle: true,
  goals: DEFAULT_GOALS,
  ignoredRules: [],
};

export type Message =
  | { type: 'CHECK_REQUEST'; requestId: string; text: string }
  /** `showUnderlines: false` means the user turned underlines off; list the issues only. */
  | { type: 'CHECK_RESULT'; requestId: string; issues: Issue[]; showUnderlines?: false }
  | { type: 'ADD_WORD'; word: string }
  | { type: 'IGNORE_ISSUE'; ruleId: string; start: number; end: number }
  /** Suppress every issue from one rule, persisted locally in settings. */
  | { type: 'IGNORE_RULE'; ruleId: string }
  | { type: 'GET_SETTINGS' }
  | { type: 'SETTINGS_RESULT'; settings: Settings }
  | { type: 'SET_SETTINGS'; patch: Partial<Settings> }
  | { type: 'GET_GOALS' }
  | { type: 'SET_GOALS'; patch: Partial<WritingGoals> }
  | { type: 'INSIGHTS_REQUEST'; requestId: string; text: string }
  | { type: 'INSIGHTS_RESULT'; requestId: string; insights: InsightsPayload }
  /** Content script mirrors the active editor text to the background/panel. */
  | { type: 'EDITOR_TEXT'; text: string }
  /** A panel that has just opened asks the page for the text it is showing. */
  | { type: 'GET_EDITOR_TEXT'; tabId?: number }
  | { type: 'GET_ANALYTICS' }
  | { type: 'ANALYTICS_RESULT'; analytics: AnalyticsSummary }
  | {
      type: 'APPLY_REPLACEMENT';
      ruleId: string;
      start: number;
      end: number;
      value: string;
    }
  /**
   * Undo an accepted fix. `start..end` now holds `value`; the content script
   * restores the checked issue's original text through the same safe edit path.
   */
  | {
      type: 'UNDO_REPLACEMENT';
      ruleId: string;
      start: number;
      end: number;
      value: string;
    }
  /**
   * Replace the active editor's entire text. The content script only applies it
   * when the field still reads `expectedText`, so a stale rewrite is ignored.
   */
  | { type: 'REPLACE_DOCUMENT'; expectedText: string; text: string }
  | { type: 'AI_STATUS'; connected: false; label: 'AI not connected' };

/** Narrowing helper that works across extension contexts. */
export function isMessage(value: unknown): value is Message {
  return typeof value === 'object' && value !== null && 'type' in value;
}
