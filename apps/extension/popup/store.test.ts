import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GOALS,
  DEFAULT_SETTINGS,
  type Message,
  type Settings,
} from '@quill/extension/shared/messages';
import type { SendMessage } from './messages';
import { createSettingsStore, mergeSettings, normalizeWord } from './store';

function cloneSettings(settings: Settings): Settings {
  return { ...settings, personalDictionary: [...settings.personalDictionary] };
}

/** A tiny in-memory stand-in for the background service worker. */
function fakeTransport(initial: Settings = DEFAULT_SETTINGS) {
  let settings = cloneSettings(initial);
  const sent: Message[] = [];
  const sendMessage: SendMessage = async (message) => {
    sent.push(message);
    switch (message.type) {
      case 'GET_SETTINGS':
        return { type: 'SETTINGS_RESULT', settings: cloneSettings(settings) };
      case 'SET_SETTINGS':
        settings = mergeSettings(settings, message.patch);
        return undefined;
      case 'ADD_WORD': {
        const word = normalizeWord(message.word);
        if (word !== '' && !settings.personalDictionary.includes(word)) {
          settings = {
            ...settings,
            personalDictionary: [...settings.personalDictionary, word],
          };
        }
        return undefined;
      }
      default:
        return undefined;
    }
  };
  return { sendMessage, sent, current: () => settings };
}

describe('normalizeWord', () => {
  it('trims and lowercases words', () => {
    expect(normalizeWord('  Colour ')).toBe('colour');
    expect(normalizeWord('THEATRE')).toBe('theatre');
  });

  it('returns an empty string for blank input', () => {
    expect(normalizeWord('   ')).toBe('');
  });
});

describe('mergeSettings', () => {
  it('fills missing fields from the base and clones the dictionary', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { enabled: false });
    expect(merged.enabled).toBe(false);
    expect(merged.locale).toBe(DEFAULT_SETTINGS.locale);
    expect(merged.personalDictionary).toEqual(DEFAULT_SETTINGS.personalDictionary);
    expect(merged.personalDictionary).not.toBe(DEFAULT_SETTINGS.personalDictionary);
  });

  it('rejects an invalid locale', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, { locale: 'fr-FR' as never });
    expect(merged.locale).toBe(DEFAULT_SETTINGS.locale);
  });
});

describe('createSettingsStore - load / save', () => {
  it('loads settings from a SETTINGS_RESULT reply', async () => {
    const custom: Settings = {
      enabled: false,
      locale: 'en-US',
      personalDictionary: ['colour'],
      showUnderlines: false,
      checkGrammar: false,
      checkSpelling: true,
      checkStyle: true,
      goals: DEFAULT_GOALS,
      ignoredRules: [],
    };
    const transport = fakeTransport(custom);
    const store = createSettingsStore(transport.sendMessage);

    await store.load();

    expect(transport.sent).toEqual([{ type: 'GET_SETTINGS' }]);
    expect(store.getSettings()).toEqual(custom);
  });

  it('keeps defaults when the background gives no SETTINGS_RESULT', async () => {
    const store = createSettingsStore(async () => undefined);
    await store.load();
    expect(store.getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('persists a patch with SET_SETTINGS and notifies subscribers', async () => {
    const transport = fakeTransport();
    const store = createSettingsStore(transport.sendMessage);
    const seen: Settings[] = [];
    const unsubscribe = store.subscribe((settings) => seen.push(settings));

    await store.update({ enabled: false, locale: 'en-US' });

    expect(transport.sent).toContainEqual({
      type: 'SET_SETTINGS',
      patch: { enabled: false, locale: 'en-US' },
    });
    expect(store.getSettings().enabled).toBe(false);
    expect(store.getSettings().locale).toBe('en-US');
    expect(transport.current().enabled).toBe(false);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]?.enabled).toBe(false);

    unsubscribe();
  });

  it('stopping a subscription prevents further notifications', async () => {
    const transport = fakeTransport();
    const store = createSettingsStore(transport.sendMessage);
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });

    await store.update({ checkStyle: false });
    const afterFirst = calls;
    unsubscribe();
    await store.update({ checkStyle: true });

    expect(calls).toBe(afterFirst);
  });
});

describe('createSettingsStore - personal dictionary', () => {
  it('adds a normalised word via ADD_WORD and avoids duplicates or blanks', async () => {
    const transport = fakeTransport();
    const store = createSettingsStore(transport.sendMessage);

    await store.addWord('  Colour ');
    expect(transport.sent).toContainEqual({ type: 'ADD_WORD', word: 'colour' });
    expect(store.getSettings().personalDictionary).toEqual(['colour']);
    expect(transport.current().personalDictionary).toEqual(['colour']);

    await store.addWord('COLOUR');
    await store.addWord('   ');
    const addMessages = transport.sent.filter((message) => message.type === 'ADD_WORD');
    expect(addMessages).toHaveLength(1);
    expect(store.getSettings().personalDictionary).toEqual(['colour']);
  });

  it('removes a word through a SET_SETTINGS patch', async () => {
    const initial: Settings = {
      ...DEFAULT_SETTINGS,
      personalDictionary: ['colour', 'theatre'],
    };
    const transport = fakeTransport(initial);
    const store = createSettingsStore(transport.sendMessage, initial);

    await store.removeWord('COLOUR');

    expect(transport.sent).toContainEqual({
      type: 'SET_SETTINGS',
      patch: { personalDictionary: ['theatre'] },
    });
    expect(store.getSettings().personalDictionary).toEqual(['theatre']);
    expect(transport.current().personalDictionary).toEqual(['theatre']);
  });

  it('does not send a message when removing an absent word', async () => {
    const transport = fakeTransport();
    const store = createSettingsStore(transport.sendMessage);

    await store.removeWord('missing');

    expect(transport.sent).toEqual([]);
  });

  it('imports a dictionary in one write and reports added/skipped counts', async () => {
    const transport = fakeTransport({
      ...DEFAULT_SETTINGS,
      personalDictionary: ['colour'],
    });
    const store = createSettingsStore(transport.sendMessage);
    await store.load();

    const result = await store.importDictionary('Colour,\ntheatre\nTHEATRE\norganise');

    expect(result).toEqual({ added: 2, skipped: 1 });
    expect(store.getSettings().personalDictionary).toEqual(['colour', 'theatre', 'organise']);
    expect(transport.current().personalDictionary).toEqual(['colour', 'theatre', 'organise']);
    expect(transport.sent.filter((message) => message.type === 'SET_SETTINGS')).toHaveLength(1);
  });

  it('does not write when an import has no new words', async () => {
    const transport = fakeTransport({
      ...DEFAULT_SETTINGS,
      personalDictionary: ['colour'],
    });
    const store = createSettingsStore(transport.sendMessage);
    await store.load();

    const result = await store.importDictionary('COLOUR\ncolour');

    expect(result).toEqual({ added: 0, skipped: 1 });
    expect(transport.sent.filter((message) => message.type === 'SET_SETTINGS')).toHaveLength(0);
  });

  it('exports a stable sorted snapshot', async () => {
    const transport = fakeTransport({
      ...DEFAULT_SETTINGS,
      personalDictionary: ['theatre', 'colour'],
    });
    const store = createSettingsStore(transport.sendMessage);
    await store.load();

    expect(store.exportDictionary()).toBe('colour\ntheatre\n');
  });
});
