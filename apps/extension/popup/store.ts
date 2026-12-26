/**
 * Settings state for the popup / options page.
 *
 * The store keeps a local, serialisable copy of `Settings` for immediate UI
 * feedback and persists every change through the background message contract
 * (`GET_SETTINGS`, `SET_SETTINGS`, `ADD_WORD`). It contains no DOM code and no
 * network calls, so it is fully unit-testable.
 */
import type { Locale } from '@quill/core';
import { DEFAULT_SETTINGS, type Message, type Settings } from '@quill/extension/shared/messages';
import { mergeDictionaryWords, parseDictionaryText, serializeDictionary } from './dictionary';
import type { SendMessage } from './messages';

export type SettingsListener = (settings: Settings) => void;

const BOOLEAN_KEYS = [
  'enabled',
  'showUnderlines',
  'checkGrammar',
  'checkSpelling',
  'checkStyle',
] as const;

/** Accept only the two dictionary locales the offline checker supports. */
export function isLocale(value: unknown): value is Locale {
  return value === 'en-GB' || value === 'en-US';
}

/** Canonical form stored in the personal dictionary. */
export function normalizeWord(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Clone a `Settings` value so callers can never mutate internal state. */
export function cloneSettings(settings: Settings): Settings {
  return { ...settings, personalDictionary: [...settings.personalDictionary] };
}

/**
 * Merge a patch onto a base, defending against malformed values received over
 * the message boundary. Unknown fields are ignored (spread keeps them out of
 * the typed shape only when callers pass typed patches).
 */
export function mergeSettings(base: Settings, patch: Partial<Settings>): Settings {
  const merged: Settings = { ...base, ...patch };
  merged.personalDictionary = Array.isArray(patch.personalDictionary)
    ? [...patch.personalDictionary]
    : [...base.personalDictionary];
  if (!isLocale(merged.locale)) merged.locale = base.locale;
  for (const key of BOOLEAN_KEYS) {
    if (typeof merged[key] !== 'boolean') merged[key] = base[key];
  }
  return merged;
}

export interface SettingsStore {
  getSettings(): Settings;
  subscribe(listener: SettingsListener): () => void;
  load(): Promise<Settings>;
  update(patch: Partial<Settings>): Promise<Settings>;
  addWord(word: string): Promise<Settings>;
  removeWord(word: string): Promise<Settings>;
  /** Add every valid word from a pasted/imported .txt file in one write. */
  importDictionary(raw: string): Promise<{ added: number; skipped: number }>;
  /** A stable, newline-delimited snapshot of the current dictionary. */
  exportDictionary(): string;
}

export function createSettingsStore(
  sendMessage: SendMessage,
  initial: Settings = DEFAULT_SETTINGS,
): SettingsStore {
  let settings: Settings = cloneSettings(initial);
  const listeners = new Set<SettingsListener>();

  function getSettings(): Settings {
    return cloneSettings(settings);
  }

  function emit(): void {
    const snapshot = getSettings();
    for (const listener of listeners) listener(snapshot);
  }

  async function load(): Promise<Settings> {
    const response = await sendMessage({ type: 'GET_SETTINGS' });
    if (response?.type === 'SETTINGS_RESULT') {
      settings = mergeSettings(DEFAULT_SETTINGS, response.settings);
    }
    emit();
    return getSettings();
  }

  async function update(patch: Partial<Settings>): Promise<Settings> {
    settings = mergeSettings(settings, patch);
    emit();
    const message: Message = { type: 'SET_SETTINGS', patch };
    await sendMessage(message);
    return getSettings();
  }

  async function addWord(word: string): Promise<Settings> {
    const normalized = normalizeWord(word);
    if (normalized === '' || settings.personalDictionary.includes(normalized)) {
      return getSettings();
    }
    settings = {
      ...settings,
      personalDictionary: [...settings.personalDictionary, normalized],
    };
    emit();
    await sendMessage({ type: 'ADD_WORD', word: normalized });
    return getSettings();
  }

  async function removeWord(word: string): Promise<Settings> {
    const normalized = normalizeWord(word);
    // Words added from a suggestion keep the capitals they were written with.
    const next = settings.personalDictionary.filter((entry) => normalizeWord(entry) !== normalized);
    if (normalized === '' || next.length === settings.personalDictionary.length) {
      return getSettings();
    }
    return update({ personalDictionary: next });
  }

  async function importDictionary(raw: string): Promise<{ added: number; skipped: number }> {
    const parsed = parseDictionaryText(raw);
    const before = settings.personalDictionary.length;
    const merged = mergeDictionaryWords(settings.personalDictionary, parsed);
    if (merged.length !== before) {
      await update({ personalDictionary: merged });
    }
    return { added: merged.length - before, skipped: parsed.length - (merged.length - before) };
  }

  function exportDictionary(): string {
    return serializeDictionary(settings.personalDictionary);
  }

  function subscribe(listener: SettingsListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    getSettings,
    subscribe,
    load,
    update,
    addWord,
    removeWord,
    importDictionary,
    exportDictionary,
  };
}
