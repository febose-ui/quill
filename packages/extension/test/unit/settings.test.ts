import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addToDictionary,
  DEFAULT_GOALS,
  DEFAULT_SETTINGS,
  getSettings,
  goalsForHost,
  hostOf,
  inDictionary,
  isSiteEnabled,
  normalizeSettings,
  normalizeSnippets,
  onSettingsChanged,
  presetGoals,
  snippetShortcuts,
  styleInstruction,
  updateSettings,
  voiceInstruction,
  withStyleSample,
} from '../../src/shared/settings';
import { DEFAULT_ENGINE_URL } from '../../src/shared/contract';

const chromeStub = () =>
  (
    globalThis as unknown as {
      chrome: {
        __reset(): void;
        storage: {
          local: {
            set(i: object): Promise<void>;
            get(k: string): Promise<Record<string, unknown>>;
          };
        };
      };
    }
  ).chrome;

beforeEach(() => chromeStub().__reset());

describe('normalizeSettings', () => {
  it('fills every default for missing or junk input', () => {
    for (const raw of [undefined, null, 42, 'x', {}, []])
      expect(normalizeSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });
  it('merges partial goals over the defaults', () => {
    expect(normalizeSettings({ goals: { formality: 'formal' } }).goals).toEqual({
      ...DEFAULT_GOALS,
      formality: 'formal',
    });
  });
  it('replaces non-array lists with empty arrays', () => {
    const s = normalizeSettings({ dictionary: 'Quill', disabledSites: { a: 1 } });
    expect(s.dictionary).toEqual([]);
    expect(s.disabledSites).toEqual([]);
  });
  it('strips trailing slashes from the engine URL and falls back when empty', () => {
    expect(normalizeSettings({ engineUrl: 'http://127.0.0.1:9999///' }).engineUrl).toBe(
      'http://127.0.0.1:9999',
    );
    expect(normalizeSettings({ engineUrl: '' }).engineUrl).toBe(DEFAULT_ENGINE_URL);
    expect(normalizeSettings({ engineUrl: 5 }).engineUrl).toBe(DEFAULT_ENGINE_URL);
  });
  it('keeps valid values and does not share default objects', () => {
    const s = normalizeSettings({ theme: 'dark', quality: 'best', showBadge: false });
    expect([s.theme, s.quality, s.showBadge]).toEqual(['dark', 'best', false]);
    s.goals.audience = 'expert';
    expect(DEFAULT_SETTINGS.goals.audience).toBe('general');
  });
  it('auto-correct defaults on and only an explicit false disables it', () => {
    expect(normalizeSettings({}).autoCorrect).toBe(true);
    expect(normalizeSettings({ autoCorrect: false }).autoCorrect).toBe(false);
    expect(normalizeSettings({ autoCorrect: true }).autoCorrect).toBe(true);
    expect(normalizeSettings({ autoCorrect: 'nope' }).autoCorrect).toBe(true);
  });
});

describe('writing voice', () => {
  it('defaults to human; academic and none round-trip; junk falls back to human', () => {
    expect(DEFAULT_SETTINGS.voice).toBe('human');
    expect(normalizeSettings({}).voice).toBe('human');
    expect(normalizeSettings({ voice: 'academic' }).voice).toBe('academic');
    expect(normalizeSettings({ voice: 'none' }).voice).toBe('none');
    expect(normalizeSettings({ voice: 'robotic' }).voice).toBe('human');
  });

  it('voiceInstruction builds the instruction for every rewrite and reply', () => {
    const human = voiceInstruction('human');
    expect(human).toContain('natural human voice');
    expect(human).toContain("no 'delve'");
    const academic = voiceInstruction('academic');
    expect(academic).toContain('scholarly register');
    expect(academic).toContain('Never invent sources');
    expect(voiceInstruction('none')).toBeUndefined();
    expect(voiceInstruction(undefined)).toBeUndefined();
  });

  it("voiceInstruction combines the voice with the user's own samples", () => {
    const samples = ['I ship small things weekly and I write like this.'];
    const out = voiceInstruction('academic', samples);
    expect(out).toContain('scholarly register');
    expect(out).toContain('I ship small things weekly');
    expect(voiceInstruction('none', samples)).toContain('I ship small things weekly');
  });

  it('presetGoals snaps goals for each voice and keeps intent as chosen', () => {
    expect(presetGoals('academic')).toEqual({
      audience: 'expert',
      formality: 'formal',
      domain: 'academic',
    });
    expect(presetGoals('human')).toEqual({
      audience: 'general',
      formality: 'neutral',
      domain: 'general',
    });
    expect(presetGoals('none')).toBeNull();
  });
});

describe('normalizeSnippets', () => {
  it('drops malformed entries and keeps well-formed ones in order', () => {
    const s = normalizeSnippets([
      { id: 'a', name: 'Thanks', text: 'Thank you so much!', shortcut: ';thanks' },
      { id: 'b', name: '', text: 'no name' },
      { id: 'c', name: 'No text', text: '   ' },
      42,
      null,
      { id: 'd', name: 'Address', text: '12 Quill Lane', shortcut: 'addr' },
    ]);
    expect(s).toEqual([
      { id: 'a', name: 'Thanks', text: 'Thank you so much!', shortcut: 'thanks' },
      { id: 'd', name: 'Address', text: '12 Quill Lane', shortcut: 'addr' },
    ]);
  });

  it('drops a duplicate shortcut and a malformed shortcut, keeping the snippet insertable', () => {
    const s = normalizeSnippets([
      { id: 'a', name: 'First', text: 'one', shortcut: 'thanks' },
      { id: 'b', name: 'Second', text: 'two', shortcut: 'thanks' },
      { id: 'c', name: 'Third', text: 'three', shortcut: 'not valid!' },
    ]);
    expect(s).toEqual([
      { id: 'a', name: 'First', text: 'one', shortcut: 'thanks' },
      { id: 'b', name: 'Second', text: 'two' },
      { id: 'c', name: 'Third', text: 'three' },
    ]);
  });

  it('de-duplicates ids and caps the list at 50', () => {
    const raw = Array.from({ length: 60 }, (_, i) => ({ name: `Snip ${i}`, text: `t${i}` }));
    const s = normalizeSnippets(raw);
    expect(s).toHaveLength(50);
    const ids = new Set(s.map((x) => x.id));
    expect(ids.size).toBe(50);
  });

  it('builds the shortcut -> snippet-text map for the content module', () => {
    const s = normalizeSettings({
      snippets: [
        { name: 'Thanks', text: 'Thank you!', shortcut: 'thanks' },
        { name: 'Plain', text: 'no shortcut' },
      ],
    });
    const map = snippetShortcuts(s);
    expect(map.size).toBe(1);
    expect(map.get('thanks')).toBe('Thank you!');
  });

  it('returns [] for junk input and never leaks into other settings', () => {
    for (const raw of [undefined, null, 'x', {}, 42]) {
      const s = normalizeSettings({ snippets: raw });
      expect(s.snippets).toEqual([]);
      expect(s.dictionary).toEqual([]);
    }
  });
});

describe('storage round trip', () => {
  it('getSettings returns defaults when nothing is stored', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });
  it('updateSettings merges a patch and persists normalized settings', async () => {
    await updateSettings({ theme: 'light' });
    const s = await updateSettings({ engineUrl: 'http://localhost:1/' });
    expect(s.theme).toBe('light');
    expect(s.engineUrl).toBe('http://localhost:1');
    expect((await chromeStub().storage.local.get('settings')).settings).toEqual(s);
  });
  it('onSettingsChanged fires with normalized settings and unsubscribes', async () => {
    const cb = vi.fn();
    const off = onSettingsChanged(cb);
    await updateSettings({ showRewrite: false });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0]).toEqual({ ...DEFAULT_SETTINGS, showRewrite: false });
    // Unrelated keys do not fire.
    await chromeStub().storage.local.set({ other: 1 });
    expect(cb).toHaveBeenCalledTimes(1);
    off();
    await updateSettings({ showRewrite: true });
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe('dictionary', () => {
  it('inDictionary is case-insensitive, trims, and ignores empty words', () => {
    const s = { dictionary: ['Quill', 'Lisboa'] };
    expect(inDictionary(s, 'quill')).toBe(true);
    expect(inDictionary(s, '  LISBOA ')).toBe(true);
    expect(inDictionary(s, 'Lisbon')).toBe(false);
    expect(inDictionary(s, '   ')).toBe(false);
  });
  it('addToDictionary trims, dedupes case-insensitively and keeps the list sorted', async () => {
    await addToDictionary('  Zed ');
    await addToDictionary('alpha');
    await addToDictionary('ALPHA');
    const s = await addToDictionary('Mike');
    expect(s.dictionary).toEqual(['alpha', 'Mike', 'Zed']);
    expect((await addToDictionary('')).dictionary).toEqual(['alpha', 'Mike', 'Zed']);
  });
});

describe('sites', () => {
  it('hostOf parses hostnames and survives junk', () => {
    expect(hostOf('https://mail.google.com/mail/u/0/#inbox')).toBe('mail.google.com');
    expect(hostOf('http://127.0.0.1:8730/x')).toBe('127.0.0.1');
    expect(hostOf('not a url')).toBe('');
  });
  it('goalsForHost applies per-site casual overrides without mutating defaults', () => {
    const s = {
      goals: { ...DEFAULT_GOALS, domain: 'business' as const, formality: 'formal' as const },
      siteProfiles: { 'x.com': { formality: 'informal' as const, domain: 'casual' as const } },
    };
    expect(goalsForHost(s, 'x.com').formality).toBe('informal');
    expect(goalsForHost(s, 'x.com').domain).toBe('casual');
    expect(goalsForHost(s, 'mail.google.com').formality).toBe('formal');
    expect(s.goals.formality).toBe('formal');
  });

  it('builds a Sound-like-me instruction and saves safe style samples', () => {
    const generic = styleInstruction([]);
    expect(generic).toContain('my own voice');
    const specific = styleInstruction([
      'Short sentence. Another one here with a few more words for the sample.',
    ]);
    expect(specific).toContain('typical sentence');
    expect(specific).toContain('Short sentence');
    const samples = withStyleSample(
      [],
      '  This   is my accepted rewrite with enough words to learn from.  ',
    );
    expect(samples).toHaveLength(1);
    expect(samples[0]).not.toContain('  ');
    expect(withStyleSample(samples, 'tiny')).toHaveLength(1);
  });

  it('isSiteEnabled honours the master switch and the per-site list', () => {
    expect(isSiteEnabled(DEFAULT_SETTINGS, 'x.com')).toBe(true);
    expect(isSiteEnabled({ ...DEFAULT_SETTINGS, disabledSites: ['x.com'] }, 'x.com')).toBe(false);
    expect(isSiteEnabled({ ...DEFAULT_SETTINGS, disabledSites: ['x.com'] }, 'www.x.com')).toBe(
      true,
    );
    expect(isSiteEnabled({ ...DEFAULT_SETTINGS, enabled: false }, 'x.com')).toBe(false);
  });
});

it('keeps every change when several are saved at once', async () => {
  await Promise.all([
    addToDictionary('Quillon'),
    addToDictionary('Benfica'),
    updateSettings({ quality: 'best' }),
    addToDictionary('Sintra'),
  ]);
  const s = await getSettings();
  expect(s.dictionary).toEqual(['Benfica', 'Quillon', 'Sintra']);
  expect(s.quality).toBe('best');
});

describe('two pages saving settings at once', () => {
  it('keeps both changes when each page saves at the same moment', async () => {
    const first = await import('../../src/shared/settings');
    vi.resetModules();
    const second = await import('../../src/shared/settings');
    await Promise.all([
      first.updateSettings({ theme: 'dark' }),
      second.updateSettings((cur) => ({ disabledSites: [...cur.disabledSites, 'example.com'] })),
    ]);
    const saved = await first.getSettings();
    expect(saved.theme).toBe('dark');
    expect(saved.disabledSites).toEqual(['example.com']);
  });

  it('serialises pages through the Web Locks API when the browser has it', async () => {
    const waiting: Array<() => void> = [];
    let held = false;
    const locks = {
      async request<T>(_name: string, fn: () => Promise<T>): Promise<T> {
        while (held) await new Promise<void>((resolve) => waiting.push(resolve));
        held = true;
        try {
          return await fn();
        } finally {
          held = false;
          waiting.shift()?.();
        }
      },
    };
    Object.defineProperty(globalThis.navigator, 'locks', { value: locks, configurable: true });
    try {
      const first = await import('../../src/shared/settings');
      vi.resetModules();
      const second = await import('../../src/shared/settings');
      const order: string[] = [];
      await Promise.all([
        first.updateSettings({ theme: 'dark' }).then(() => order.push('first')),
        second.updateSettings({ language: 'en-US' }).then(() => order.push('second')),
      ]);
      expect(order.sort()).toEqual(['first', 'second']);
      const saved = await first.getSettings();
      expect([saved.theme, saved.language]).toEqual(['dark', 'en-US']);
    } finally {
      delete (globalThis.navigator as { locks?: unknown }).locks;
    }
  });
});
