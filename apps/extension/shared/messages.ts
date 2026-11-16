/**
 * Message contract between the extension's content scripts / UI and its
 * background service worker. OWNED BY THE LEAD ENGINEER - do not edit.
 * All messages are local (chrome.runtime); nothing leaves the browser.
 */
import type { Issue, Locale } from '@quill/core';

export interface Settings {
  enabled: boolean;
  locale: Locale;
  personalDictionary: string[];
  showUnderlines: boolean;
  checkGrammar: boolean;
  checkSpelling: boolean;
  checkStyle: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  locale: 'en-GB',
  personalDictionary: [],
  showUnderlines: true,
  checkGrammar: true,
  checkSpelling: true,
  checkStyle: true,
};

export type Message =
  | { type: 'CHECK_REQUEST'; requestId: string; text: string }
  | { type: 'CHECK_RESULT'; requestId: string; issues: Issue[] }
  | { type: 'ADD_WORD'; word: string }
  | { type: 'IGNORE_ISSUE'; ruleId: string; start: number; end: number }
  | { type: 'GET_SETTINGS' }
  | { type: 'SETTINGS_RESULT'; settings: Settings }
  | { type: 'SET_SETTINGS'; patch: Partial<Settings> }
  | { type: 'AI_STATUS'; connected: false; label: 'AI not connected' };

/** Narrowing helper that works across extension contexts. */
export function isMessage(value: unknown): value is Message {
  return typeof value === 'object' && value !== null && 'type' in value;
}
