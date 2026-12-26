// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CheckContext, Issue, PersonalDictionary, WritingGoals } from '@quill/core';
import { checkText } from '@quill/core/engine';
import { hydrateWordLog } from '@quill/core/analytics';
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

  it('SET_GOALS ignores invalid patch values instead of resetting to defaults', async () => {
    const storage = createMemoryStorage();
    const background = createBackground({ storage });

    await background.handle({
      type: 'SET_GOALS',
      patch: { formality: 'formal', dailyWordGoal: 500 },
    });

    // Malformed values must be ignored, preserving the deliberate settings.
    const invalid = await background.handle({
      type: 'SET_GOALS',
      patch: {
        formality: 'bogus',
        dailyWordGoal: -5,
        audience: 'not-an-audience',
      } as unknown as Partial<WritingGoals>,
    });
    expect(invalid).toEqual({
      type: 'SETTINGS_RESULT',
      settings: {
        ...DEFAULT_SETTINGS,
        goals: { ...DEFAULT_GOALS, formality: 'formal', dailyWordGoal: 500 },
      },
    });

    // A mixed patch applies the valid fields while keeping the invalid ones.
    const mixed = await background.handle({
      type: 'SET_GOALS',
      patch: { tone: 'friendly', intent: 'nonsense' as 'inform' },
    });
    expect(mixed?.type).toBe('SETTINGS_RESULT');
    if (mixed?.type !== 'SETTINGS_RESULT') return;
    expect(mixed.settings.goals?.tone).toBe('friendly');
    expect(mixed.settings.goals?.intent).toBe('inform');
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
        aiWriting: {
          label: 'low',
          likelihood: 0,
          evidence: [],
          summary: expect.any(String),
          disclaimer: 'Heuristic only — not proof of AI authorship.',
        },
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

  it('targets the originating sender tab instead of the active tab', async () => {
    const query = vi.fn(() => Promise.resolve([{ id: 99 }]));
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      tabs: { query, sendMessage },
    });

    await expect(background.handle(replacement, { tab: { id: 7 } })).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith(7, replacement);
    // The active tab is only queried when the sender has no tab id.
    expect(query).not.toHaveBeenCalled();
  });

  it('sends an edit only to the frame last written in', async () => {
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      tabs: { query: () => Promise.resolve([{ id: 7 }]), sendMessage },
      runtimeSend: { sendMessage: () => Promise.resolve() },
    });
    const typed: Message = { type: 'EDITOR_TEXT', text: 'This is is it.' };
    await background.handle(typed, { tab: { id: 7 }, frameId: 0 });
    await background.handle(typed, { tab: { id: 7 }, frameId: 12 });

    await background.handle(replacement);
    expect(sendMessage).toHaveBeenLastCalledWith(7, replacement, { frameId: 12 });
  });

  it('falls back to the active tab when the sender has no tab id', async () => {
    const query = vi.fn(() => Promise.resolve([{ id: 99 }]));
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      tabs: { query, sendMessage },
    });

    await expect(background.handle(replacement, {})).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledWith({ active: true, currentWindow: true });
    expect(sendMessage).toHaveBeenCalledWith(99, replacement);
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

describe('REPLACE_DOCUMENT', () => {
  const replacement: Message = {
    type: 'REPLACE_DOCUMENT',
    expectedText: 'the the cat',
    text: 'the cat',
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

  it('targets the originating sender tab and has no reply body', async () => {
    const query = vi.fn(() => Promise.resolve([{ id: 99 }]));
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      tabs: { query, sendMessage },
    });

    await expect(background.handle(replacement, { tab: { id: 7 } })).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith(7, replacement);
    expect(query).not.toHaveBeenCalled();
  });

  it('does nothing when there is no tab and never throws on port errors', async () => {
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

  it('captures the offending text and survives offset shifts from later edits', async () => {
    vi.useFakeTimers();
    // The checker reports the same logical issue at shifting offsets.
    let issues: Issue[] = [{ ...sampleIssue, start: 4, end: 7, original: 'the' }];
    const background = createBackground({
      storage: createMemoryStorage(),
      check: () => ({ text: 'the the cat', issues }),
      debounceMs: 10,
    });

    // A check must resolve first so the last result is known when ignoring.
    const first = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'before',
      text: 'the the cat',
    });
    await vi.advanceTimersByTimeAsync(10);
    await first;

    await background.handle({
      type: 'IGNORE_ISSUE',
      ruleId: 'repeated-word',
      start: 4,
      end: 7,
    });
    expect(background.getIgnoredIssues()).toEqual([
      { ruleId: 'repeated-word', start: 4, end: 7, original: 'the' },
    ]);

    // Simulate an edit that shifts the same issue from 4-7 to 6-9.
    issues = [{ ...sampleIssue, start: 6, end: 9, original: 'the' }];
    const shifted = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'after',
      text: 'a b the the cat',
    });
    await vi.advanceTimersByTimeAsync(10);
    await expect(shifted).resolves.toEqual({
      type: 'CHECK_RESULT',
      requestId: 'after',
      issues: [],
    });
  });

  it('does not ignore an unrelated issue that only shares the ruleId', async () => {
    vi.useFakeTimers();
    let issues: Issue[] = [{ ...sampleIssue, start: 4, end: 7, original: 'the' }];
    const background = createBackground({
      storage: createMemoryStorage(),
      check: () => ({ text: 'the the cat', issues }),
      debounceMs: 10,
    });

    const first = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'before',
      text: 'the the cat',
    });
    await vi.advanceTimersByTimeAsync(10);
    await first;

    await background.handle({
      type: 'IGNORE_ISSUE',
      ruleId: 'repeated-word',
      start: 4,
      end: 7,
    });

    // Same ruleId and offsets but different offending text -> keep the issue.
    const different = { ...sampleIssue, start: 4, end: 7, original: 'xxx' };
    issues = [different];
    const result = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'different',
      text: 'xxx the cat',
    });
    await vi.advanceTimersByTimeAsync(10);
    await expect(result).resolves.toEqual({
      type: 'CHECK_RESULT',
      requestId: 'different',
      issues: [different],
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

describe('rule-wide suppression and undo', () => {
  it('persists IGNORE_RULE and filters that rule from later checks', async () => {
    vi.useFakeTimers();
    const check = vi.fn((context: CheckContext) => ({ text: context.text, issues: [sampleIssue] }));
    const background = createBackground({
      storage: createMemoryStorage(),
      check,
      debounceMs: 0,
    });

    await expect(
      background.handle({ type: 'IGNORE_RULE', ruleId: 'repeated-word' }),
    ).resolves.toBeUndefined();
    expect((await background.getSettings()).ignoredRules).toEqual(['repeated-word']);

    const pending = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'ignored',
      text: 'xxx the cat',
    });
    await vi.advanceTimersByTimeAsync(0);
    await expect(pending).resolves.toEqual({
      type: 'CHECK_RESULT',
      requestId: 'ignored',
      issues: [],
    });

    // A repeated suppression is a no-op rather than a duplicate entry.
    await background.handle({ type: 'IGNORE_RULE', ruleId: 'repeated-word' });
    expect((await background.getSettings()).ignoredRules).toEqual(['repeated-word']);
  });

  it('never switches off the whole spell checker for one word', async () => {
    const background = createBackground({ storage: createMemoryStorage() });
    await background.handle({ type: 'IGNORE_RULE', ruleId: 'spelling' });
    await background.handle({ type: 'ADD_WORD', word: 'teh' });
    const settings = await background.getSettings();
    expect(settings.ignoredRules).toEqual([]);
    expect(settings.personalDictionary).toEqual(['teh']);
  });

  it('brings spell checking back where an older version switched it off', () => {
    expect(mergeSettings({ ignoredRules: ['spelling', 'repeated-word'] }).ignoredRules).toEqual([
      'repeated-word',
    ]);
  });

  it('forwards UNDO_REPLACEMENT to the originating tab', async () => {
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      tabs: { query: () => Promise.resolve([{ id: 42 }]), sendMessage },
    });
    const undo: Message = {
      type: 'UNDO_REPLACEMENT',
      ruleId: 'repeated-word',
      start: 4,
      end: 6,
      value: 'the',
    };

    await expect(background.handle(undo, { tab: { id: 7 } })).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith(7, undo);
  });
});

describe('ignoring one issue', () => {
  it('tells the page, so it stops showing the issue', async () => {
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      tabs: { query: () => Promise.resolve([{ id: 42 }]), sendMessage },
    });
    const ignore: Message = { type: 'IGNORE_ISSUE', ruleId: 'spelling', start: 0, end: 3 };
    await background.handle(ignore, { tab: { id: 7 } });
    expect(sendMessage).toHaveBeenCalledWith(7, ignore);
  });
});

describe('words written today', () => {
  const essay = Array.from({ length: 100 }, (_, i) => `word${i}`).join(' ');

  it.each([
    ['typing on', [essay, `${essay} and more`], 102],
    ['deleting a word', [essay, essay.replace('word50 ', '')], 100],
    ['correcting a word', [essay, essay.replace('word50', 'words')], 100],
    ['clearing the field and starting over', ['one two three', '', 'four five'], 5],
    ['going back and forth between two texts', [essay, 'a short note', essay, 'a short note'], 103],
  ])('counts %s once', async (_name, texts, words) => {
    vi.useFakeTimers();
    hydrateWordLog([]);
    const background = createBackground({
      storage: createMemoryStorage(),
      check: ({ text }) => ({ text, issues: [] }),
      debounceMs: 0,
    });
    for (const [i, text] of texts.entries()) {
      const check = background.handle({ type: 'CHECK_REQUEST', requestId: `r${i}`, text });
      await vi.advanceTimersByTimeAsync(1);
      await check;
    }
    const result = await background.handle({ type: 'GET_ANALYTICS' });
    expect(result).toMatchObject({ type: 'ANALYTICS_RESULT' });
    if (result?.type !== 'ANALYTICS_RESULT') return;
    expect(result.analytics.weekly.reduce((sum, day) => sum + day.words, 0)).toBe(words);
  });
});

describe('goals affect check results', () => {
  const styleIssue: Issue = {
    ...sampleIssue,
    ruleId: 'long-sentence',
    category: 'style',
    severity: 'suggestion',
    title: 'Long sentence',
  };

  it('removes style suggestions for casual writing but keeps grammar errors', async () => {
    vi.useFakeTimers();
    const check = vi.fn((context: CheckContext) => ({
      text: context.text,
      issues: [styleIssue, sampleIssue],
    }));
    const background = createBackground({
      storage: createMemoryStorage({
        settings: {
          ...DEFAULT_SETTINGS,
          goals: { ...DEFAULT_GOALS, formality: 'casual' },
        },
      }),
      check,
      debounceMs: 0,
    });

    const pending = background.handle({ type: 'CHECK_REQUEST', requestId: 'casual', text: 'abc' });
    await vi.advanceTimersByTimeAsync(0);
    const result = await pending;

    expect(result).toEqual({
      type: 'CHECK_RESULT',
      requestId: 'casual',
      issues: [sampleIssue],
    });
  });
});

describe('debounced checks', () => {
  it('checks each independent requestId and echoes each requestId', async () => {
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

    // Distinct requestIds are independent callers: none may cancel another.
    expect(check).toHaveBeenCalledTimes(3);
    expect(check.mock.calls.map((call) => call[0].text)).toEqual(['one', 'two', 'three']);
    expect(a).toEqual({ type: 'CHECK_RESULT', requestId: '1', issues: [] });
    expect(b).toEqual({ type: 'CHECK_RESULT', requestId: '2', issues: [] });
    expect(c).toEqual({ type: 'CHECK_RESULT', requestId: '3', issues: [] });
  });

  it('tells the page when underlines are turned off', async () => {
    const background = createBackground({
      storage: createMemoryStorage(),
      check: (context) => ({ text: context.text, issues: [] }),
      debounceMs: 0,
    });
    const request = { type: 'CHECK_REQUEST', requestId: '1', text: 'one' } as const;

    await background.handle({ type: 'SET_SETTINGS', patch: { showUnderlines: false } });
    expect(await background.handle(request)).toMatchObject({ showUnderlines: false });
    await background.handle({ type: 'SET_SETTINGS', patch: { showUnderlines: true } });
    expect(await background.handle(request)).not.toHaveProperty('showUnderlines');
  });

  it('keeps newest-text-wins only when the same requestId is re-issued', async () => {
    vi.useFakeTimers();
    const check = vi.fn((context: CheckContext) => ({ text: context.text, issues: [] }));
    const background = createBackground({
      storage: createMemoryStorage(),
      check,
      debounceMs: 100,
    });

    const first = background.handle({ type: 'CHECK_REQUEST', requestId: 'same', text: 'old' });
    const second = background.handle({ type: 'CHECK_REQUEST', requestId: 'same', text: 'new' });

    await vi.advanceTimersByTimeAsync(100);
    const [a, b] = await Promise.all([first, second]);

    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.calls[0]?.[0].text).toBe('new');
    // The superseded same-id promise still resolves so its sender is not hung.
    expect(a).toEqual({ type: 'CHECK_RESULT', requestId: 'same', issues: [] });
    expect(b).toEqual({ type: 'CHECK_RESULT', requestId: 'same', issues: [] });
  });

  it('does not let a side-panel check erase a concurrent content-script result', async () => {
    vi.useFakeTimers();
    const issue = { ...sampleIssue };
    const check = vi.fn((context: CheckContext) => ({ text: context.text, issues: [issue] }));
    const background = createBackground({
      storage: createMemoryStorage(),
      check,
      debounceMs: 100,
    });

    // A content-script check is pending, then a side-panel check arrives.
    const contentCheck = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'content-1',
      text: 'the the cat',
    });
    const panelCheck = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'panel-1',
      text: 'the the cat',
    });

    await vi.advanceTimersByTimeAsync(100);
    const [contentResult, panelResult] = await Promise.all([contentCheck, panelCheck]);

    // Both callers receive the genuine issues - neither gets a spurious empty
    // result that would erase underlines in the content script.
    expect(contentResult).toEqual({
      type: 'CHECK_RESULT',
      requestId: 'content-1',
      issues: [issue],
    });
    expect(panelResult).toEqual({ type: 'CHECK_RESULT', requestId: 'panel-1', issues: [issue] });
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

  it('always answers sendResponse (and never rejects) when storage fails', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      const addListener = vi.fn();
      (globalThis as unknown as { chrome: unknown }).chrome = {
        runtime: { onMessage: { addListener } },
        storage: {
          local: {
            // Throwing from the callback-style adapter makes the promise-based
            // `getSettings()` reject, exercising the listener's catch path.
            get: () => {
              throw new Error('storage down');
            },
            set: (_items: Record<string, unknown>, callback?: () => void) => {
              callback?.();
            },
          },
        },
      };

      vi.resetModules();
      await import('./index');
      const listener = addListener.mock.calls[0]?.[0] as Listener;

      const reply = vi.fn();
      expect(listener({ type: 'GET_SETTINGS' }, {}, reply)).toBe(true);
      // The listener must reply even though the storage adapter cannot resolve.
      await vi.waitFor(() => expect(reply).toHaveBeenCalledTimes(1));
      expect(reply).toHaveBeenCalledWith(undefined);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('extension-page edit routing', () => {
  const edits: Message[] = [
    { type: 'REPLACE_DOCUMENT', expectedText: 'the the cat', text: 'the cat' },
    { type: 'APPLY_REPLACEMENT', ruleId: 'repeat', start: 0, end: 7, value: 'the' },
    { type: 'UNDO_REPLACEMENT', ruleId: 'repeat', start: 0, end: 3, value: 'the the' },
  ];
  for (const edit of edits)
    it(`routes ${edit.type} to the mirrored editor rather than the panel tab`, async () => {
      const query = vi.fn(() => Promise.resolve([{ id: 99 }]));
      const sendMessage = vi.fn(() => Promise.resolve());
      const background = createBackground({
        storage: createMemoryStorage(),
        tabs: { query, sendMessage },
      });
      await background.handle(
        { type: 'EDITOR_TEXT', text: 'the the cat' },
        { url: 'http://localhost/essay', tab: { id: 7 } },
      );
      await background.handle(edit, {
        url: 'chrome-extension://quill/sidepanel/sidepanel.html',
        tab: { id: 99 },
      });
      expect(sendMessage).toHaveBeenCalledWith(7, edit);
      expect(query).not.toHaveBeenCalled();
    });
});

describe('ignores stay in the tab they came from', () => {
  const word = (original: string): Issue => ({
    ...sampleIssue,
    ruleId: 'spelling',
    start: 0,
    end: original.length,
    original,
  });
  const tab = (id: number) => ({ tab: { id }, url: `https://example.org/${id}` });
  const panel = { url: 'chrome-extension://quill/sidepanel/sidepanel.html' };

  function setup() {
    vi.useFakeTimers();
    const background = createBackground({
      storage: createMemoryStorage(),
      check: ({ text }) => ({ text, issues: text ? [word(text)] : [] }),
      debounceMs: 10,
      tabs: { query: async () => [], sendMessage: () => undefined },
    });
    let n = 0;
    const check = async (text: string, sender?: Parameters<typeof background.handle>[1]) => {
      const pending = background.handle(
        { type: 'CHECK_REQUEST', requestId: `r${++n}`, text },
        sender,
      );
      await vi.advanceTimersByTimeAsync(10);
      const result = await pending;
      return result?.type === 'CHECK_RESULT' ? result.issues.map((i) => i.original) : undefined;
    };
    const ignore = (text: string, sender?: Parameters<typeof background.handle>[1]) =>
      background.handle(
        { type: 'IGNORE_ISSUE', ruleId: 'spelling', start: 0, end: text.length },
        sender,
      );
    return { background, check, ignore };
  }

  it('an issue ignored in one tab still shows in another', async () => {
    const { check, ignore } = setup();
    expect(await check('teh', tab(1))).toEqual(['teh']);
    await ignore('teh', tab(1));
    expect(await check('teh', tab(1))).toEqual([]);
    expect(await check('teh', tab(2))).toEqual(['teh']);
  });

  it("captures the text from the tab's own last check, not the most recent one", async () => {
    const { background, check, ignore } = setup();
    await check('teh', tab(1));
    await check('wat', tab(2)); // same rule and offsets, other tab, checked later
    await ignore('teh', tab(1));
    expect(background.getIgnoredIssues()).toEqual([
      { ruleId: 'spelling', start: 0, end: 3, original: 'teh' },
    ]);
    expect(await check('wat', tab(2))).toEqual(['wat']);
  });

  it('an extension page ignores in the tab whose editor it mirrors', async () => {
    const { background, check, ignore } = setup();
    await background.handle({ type: 'EDITOR_TEXT', text: 'teh' }, tab(1));
    await check('teh', tab(1));
    // The panel can itself be open in a tab, which must not become the scope.
    await ignore('teh', { ...panel, tab: { id: 99 } });
    expect(await check('teh', tab(1))).toEqual([]);
    expect(await check('teh', tab(2))).toEqual(['teh']);
  });

  it('two tabs using the same request id both get their own answer', async () => {
    const { background } = setup();
    const a = background.handle({ type: 'CHECK_REQUEST', requestId: 'same', text: 'one' }, tab(1));
    const b = background.handle({ type: 'CHECK_REQUEST', requestId: 'same', text: 'two' }, tab(2));
    await vi.advanceTimersByTimeAsync(10);
    expect((await a) as { issues: Issue[] }).toMatchObject({ issues: [{ original: 'one' }] });
    expect((await b) as { issues: Issue[] }).toMatchObject({ issues: [{ original: 'two' }] });
  });
});
