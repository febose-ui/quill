// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckContext, Issue, PersonalDictionary } from '@quill/core';
import { checkText } from '@quill/core/engine';
import { goalAdherence } from '@quill/core/goals';
import { isFiniteInsights } from '@quill/extension/engine/insights';
import { DEFAULT_GOALS, DEFAULT_SETTINGS, type Message } from '@quill/extension/shared/messages';
import {
  createBackground,
  createChromeStorage,
  createMemoryStorage,
  mergeGoals,
  mergeSettings,
  type StorageLike,
} from './index';

type Listener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response?: Message) => void,
) => boolean;

const sampleIssue: Issue = {
  ruleId: 'repeated-word',
  category: 'grammar',
  severity: 'warning',
  title: 'Repeated word',
  message: 'You repeated a word.',
  start: 4,
  end: 7,
  original: 'the',
  replacements: [{ value: 'the' }],
};

const emptyDictionary: PersonalDictionary = {
  has: () => false,
  add: () => undefined,
  remove: () => undefined,
  words: () => [],
};

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
});

describe('settings load and save', () => {
  it('merges stored settings over defaults', async () => {
    const storage = createMemoryStorage({
      settings: { enabled: false, locale: 'en-US', personalDictionary: ['colour'] },
    });
    const background = createBackground({ storage });

    await expect(background.handle({ type: 'GET_SETTINGS' })).resolves.toEqual({
      type: 'SETTINGS_RESULT',
      settings: {
        ...DEFAULT_SETTINGS,
        enabled: false,
        locale: 'en-US',
        personalDictionary: ['colour'],
      },
    });
  });

  it('ignores malformed persisted values', () => {
    expect(mergeSettings({ locale: 'fr', enabled: 'yes', personalDictionary: [1, 'ok'] })).toEqual({
      ...DEFAULT_SETTINGS,
      personalDictionary: ['ok'],
    });
    expect(mergeSettings('garbage')).toEqual(DEFAULT_SETTINGS);
  });

  it('applies a patch and persists it', async () => {
    const storage = createMemoryStorage();
    const setSpy = vi.spyOn(storage, 'set');
    const background = createBackground({ storage });

    const expected = {
      ...DEFAULT_SETTINGS,
      checkGrammar: false,
      personalDictionary: ['café'],
    };
    await expect(
      background.handle({
        type: 'SET_SETTINGS',
        patch: { checkGrammar: false, personalDictionary: ['café'] },
      }),
    ).resolves.toEqual({ type: 'SETTINGS_RESULT', settings: expected });
    expect(setSpy).toHaveBeenCalledWith({ settings: expected });
    await expect(background.handle({ type: 'GET_SETTINGS' })).resolves.toEqual({
      type: 'SETTINGS_RESULT',
      settings: expected,
    });
  });
});

describe('personal dictionary', () => {
  it('adds and de-duplicates words in settings storage', async () => {
    const storage = createMemoryStorage({ settings: { personalDictionary: ['colour'] } });
    const background = createBackground({ storage });

    const added = await background.handle({ type: 'ADD_WORD', word: '  aluminium  ' });
    expect(added).toEqual({
      type: 'SETTINGS_RESULT',
      settings: { ...DEFAULT_SETTINGS, personalDictionary: ['colour', 'aluminium'] },
    });

    await expect(background.handle({ type: 'ADD_WORD', word: 'aluminium' })).resolves.toEqual(
      added,
    );
    await expect(background.handle({ type: 'ADD_WORD', word: '   ' })).resolves.toEqual(added);
    expect((await background.getSettings()).personalDictionary).toEqual(['colour', 'aluminium']);
  });
});

describe('goals', () => {
  it('merges stored goals over defaults and ignores malformed values', () => {
    expect(
      mergeGoals({
        formality: 'formal',
        audience: 'business',
        dailyWordGoal: 500,
        intent: 'not-a-goal',
        locale: 'ignored',
      }),
    ).toEqual({
      ...DEFAULT_GOALS,
      formality: 'formal',
      audience: 'business',
      dailyWordGoal: 500,
    });
    expect(mergeGoals('garbage')).toEqual(DEFAULT_GOALS);
    expect(mergeGoals({ dailyWordGoal: -1 })).toEqual(DEFAULT_GOALS);
  });

  it('GET_GOALS replies with SETTINGS_RESULT using settings.goals ?? DEFAULT_GOALS', async () => {
    const empty = createBackground({ storage: createMemoryStorage() });
    await expect(empty.handle({ type: 'GET_GOALS' })).resolves.toEqual({
      type: 'SETTINGS_RESULT',
      settings: DEFAULT_SETTINGS,
    });

    const stored = createBackground({
      storage: createMemoryStorage({
        settings: { goals: { formality: 'casual', dailyWordGoal: 250 } },
      }),
    });
    await expect(stored.handle({ type: 'GET_GOALS' })).resolves.toEqual({
      type: 'SETTINGS_RESULT',
      settings: {
        ...DEFAULT_SETTINGS,
        goals: { ...DEFAULT_GOALS, formality: 'casual', dailyWordGoal: 250 },
      },
    });
  });

  it('SET_GOALS patches, persists and reloads goals across a controller restart', async () => {
    const storage = createMemoryStorage();
    const setSpy = vi.spyOn(storage, 'set');
    const background = createBackground({ storage });

    const patch = {
      formality: 'formal' as const,
      audience: 'business' as const,
      dailyWordGoal: 500,
    };
    const expectedSettings = { ...DEFAULT_SETTINGS, goals: { ...DEFAULT_GOALS, ...patch } };
    await expect(background.handle({ type: 'SET_GOALS', patch })).resolves.toEqual({
      type: 'SETTINGS_RESULT',
      settings: expectedSettings,
    });
    expect(setSpy).toHaveBeenCalledWith({ settings: expectedSettings });

    // A fresh controller has no settings cache, so goals must come back from
    // chrome.storage.local rather than being silently replaced by defaults.
    const restarted = createBackground({ storage });
    await expect(restarted.handle({ type: 'GET_GOALS' })).resolves.toEqual({
      type: 'SETTINGS_RESULT',
      settings: expectedSettings,
    });
  });
});

describe('insights', () => {
  it('INSIGHTS_RESULT runs the real engine and core modules with finite values', async () => {
    const text = 'This is is a test.';
    const background = createBackground({ storage: createMemoryStorage() });
    const response = await background.handle({
      type: 'INSIGHTS_REQUEST',
      requestId: 'ins-1',
      text,
    });

    expect(response?.type).toBe('INSIGHTS_RESULT');
    if (response?.type !== 'INSIGHTS_RESULT') return;
    expect(response.requestId).toBe('ins-1');

    const insights = response.insights;
    expect(isFiniteInsights(insights)).toBe(true);
    expect(insights.stats.words).toBeGreaterThan(0);
    expect(insights.issueCount).toBeGreaterThan(0);

    const categoryTotal = Object.values(insights.categoryCounts).reduce(
      (sum, count) => sum + (count ?? 0),
      0,
    );
    expect(categoryTotal).toBe(insights.issueCount);

    // buildInsights received the canonical goalAdherence override.
    const canonical = goalAdherence(checkText(text, 'en-GB', emptyDictionary), DEFAULT_GOALS);
    expect(insights.goalAdherence).toBe(canonical);
  });

  it('falls back to a finite empty payload when settings cannot be read', async () => {
    const failingStorage: StorageLike = {
      get: () => Promise.reject(new Error('storage unavailable')),
      set: () => Promise.resolve(),
    };
    const background = createBackground({ storage: failingStorage });
    await expect(
      background.handle({ type: 'INSIGHTS_REQUEST', requestId: 'x', text: 'hello world' }),
    ).resolves.toEqual({
      type: 'INSIGHTS_RESULT',
      requestId: 'x',
      insights: {
        scores: { clarity: 0, engagement: 0, delivery: 0, overall: 0 },
        tone: { label: 'neutral', confidence: 0, evidence: [] },
        stats: { words: 0, characters: 0, sentences: 0, paragraphs: 0, readingMinutes: 0 },
        categoryCounts: {},
        goalAdherence: 0,
        issueCount: 0,
      },
    });
  });
});

describe('APPLY_REPLACEMENT', () => {
  const replacement: Message = {
    type: 'APPLY_REPLACEMENT',
    ruleId: 'repeated-word',
    start: 5,
    end: 10,
    value: 'is',
  };

  it('forwards the message to the active tab through the injected tabs port', async () => {
    const query = vi.fn(() => Promise.resolve([{ id: 42 }]));
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      tabs: { query, sendMessage },
    });

    await expect(background.handle(replacement)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledWith({ active: true, currentWindow: true });
    expect(sendMessage).toHaveBeenCalledWith(42, replacement);
  });

  it('falls back to the global chrome.tabs port when none is injected', async () => {
    const sendMessage = vi.fn(() => Promise.resolve());
    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabs: { query: () => Promise.resolve([{ id: 7 }]), sendMessage },
    };
    const background = createBackground({ storage: createMemoryStorage() });

    await expect(background.handle(replacement)).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith(7, replacement);
  });

  it('does nothing when there is no active tab and never throws on port errors', async () => {
    const sendMessage = vi.fn(() => Promise.resolve());
    const noTab = createBackground({
      storage: createMemoryStorage(),
      tabs: { query: () => Promise.resolve([]), sendMessage },
    });
    await expect(noTab.handle(replacement)).resolves.toBeUndefined();
    expect(sendMessage).not.toHaveBeenCalled();

    const broken = createBackground({
      storage: createMemoryStorage(),
      tabs: {
        query: () => Promise.reject(new Error('no tabs permission')),
        sendMessage,
      },
    });
    await expect(broken.handle(replacement)).resolves.toBeUndefined();
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe('ignored issues', () => {
  it('remembers a ruleId/range pair and filters that issue from checks', async () => {
    vi.useFakeTimers();
    const background = createBackground({
      storage: createMemoryStorage(),
      check: () => ({ text: 'the the cat', issues: [sampleIssue] }),
      debounceMs: 120,
    });

    await background.handle({
      type: 'IGNORE_ISSUE',
      ruleId: 'repeated-word',
      start: 4,
      end: 7,
    });
    expect(background.getIgnoredIssues()).toEqual([{ ruleId: 'repeated-word', start: 4, end: 7 }]);

    const pending = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'ignored',
      text: 'the the cat',
    });
    await vi.advanceTimersByTimeAsync(120);

    await expect(pending).resolves.toEqual({
      type: 'CHECK_RESULT',
      requestId: 'ignored',
      issues: [],
    });
  });
});

describe('AI seam', () => {
  it('answers AI_STATUS with the disconnected placeholder without storage access', async () => {
    const storage = createMemoryStorage();
    const getSpy = vi.spyOn(storage, 'get');
    const background = createBackground({ storage });

    await expect(
      background.handle({ type: 'AI_STATUS', connected: false, label: 'AI not connected' }),
    ).resolves.toEqual({
      type: 'AI_STATUS',
      connected: false,
      label: 'AI not connected',
    });
    expect(getSpy).not.toHaveBeenCalled();
  });
});

describe('debounced checks', () => {
  it('runs only the newest request and echoes its requestId', async () => {
    vi.useFakeTimers();
    const check = vi.fn((context: CheckContext) => ({ text: context.text, issues: [] }));
    const background = createBackground({
      storage: createMemoryStorage(),
      check,
      debounceMs: 100,
    });

    const first = background.handle({ type: 'CHECK_REQUEST', requestId: '1', text: 'one' });
    const second = background.handle({ type: 'CHECK_REQUEST', requestId: '2', text: 'two' });
    const third = background.handle({ type: 'CHECK_REQUEST', requestId: '3', text: 'three' });

    await vi.advanceTimersByTimeAsync(100);
    const [a, b, c] = await Promise.all([first, second, third]);

    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.calls[0]?.[0].text).toBe('three');
    expect(c).toEqual({ type: 'CHECK_RESULT', requestId: '3', issues: [] });
    // Superseded requests still resolve so no sender is left waiting.
    expect(a).toEqual({ type: 'CHECK_RESULT', requestId: '1', issues: [] });
    expect(b).toEqual({ type: 'CHECK_RESULT', requestId: '2', issues: [] });
  });

  it('dispose cancels a pending check', async () => {
    vi.useFakeTimers();
    const check = vi.fn((context: CheckContext) => ({ text: context.text, issues: [] }));
    const background = createBackground({
      storage: createMemoryStorage(),
      check,
      debounceMs: 100,
    });

    const pending = background.handle({ type: 'CHECK_REQUEST', requestId: 'x', text: 'hello' });
    background.dispose();
    await vi.advanceTimersByTimeAsync(500);

    expect(check).not.toHaveBeenCalled();
    await expect(pending).resolves.toEqual({ type: 'CHECK_RESULT', requestId: 'x', issues: [] });
  });
});

describe('chrome runtime wiring', () => {
  it('adapts callback-based chrome.storage.local to promises', async () => {
    const stored: Record<string, unknown> = {};
    const local = {
      get: (
        _keys: string | string[] | null,
        callback: (items: Record<string, unknown>) => void,
      ) => {
        callback({ ...stored });
      },
      set: (patch: Record<string, unknown>, callback?: () => void) => {
        Object.assign(stored, patch);
        callback?.();
      },
    };
    const storage = createChromeStorage(local);
    await storage.set({ settings: { enabled: false } });
    await expect(storage.get('settings')).resolves.toEqual({ settings: { enabled: false } });
  });

  it('registers a runtime listener when loaded as the service worker', async () => {
    const stored: Record<string, unknown> = {};
    const local = {
      get: vi.fn(
        (_keys: string | string[] | null, callback: (items: Record<string, unknown>) => void) => {
          callback({ ...stored });
        },
      ),
      set: vi.fn((patch: Record<string, unknown>, callback?: () => void) => {
        Object.assign(stored, patch);
        callback?.();
      }),
    };
    const addListener = vi.fn();
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: { onMessage: { addListener } },
      storage: { local },
    };

    // Fresh import so the module-level auto-registration runs with our mock.
    vi.resetModules();
    await import('./index');

    expect(addListener).toHaveBeenCalledTimes(1);
    const listener = addListener.mock.calls[0]?.[0] as Listener;
    expect(listener('not a message', {}, () => undefined)).toBe(false);

    const reply = vi.fn();
    expect(listener({ type: 'GET_SETTINGS' }, {}, reply)).toBe(true);
    await vi.waitFor(() => {
      expect(reply).toHaveBeenCalledWith({ type: 'SETTINGS_RESULT', settings: DEFAULT_SETTINGS });
    });
    expect(local.get).toHaveBeenCalled();
  });
});
