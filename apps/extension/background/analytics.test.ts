// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckContext, InsightsPayload } from '@quill/core';
import { DEFAULT_SETTINGS, type Message } from '@quill/extension/shared/messages';
import { isFiniteInsights } from '@quill/extension/engine/insights';
import {
  createBackground,
  createMemoryStorage,
  currentAnalytics,
  parseWordLog,
  WORD_LOG_KEY,
  type StorageLike,
} from './index';

function localDate(year: number, monthIndex: number, day: number): Date {
  return new Date(year, monthIndex, day, 12, 0, 0);
}

function insightsFrom(message: Message | undefined): InsightsPayload {
  if (message?.type !== 'INSIGHTS_RESULT') throw new Error('expected INSIGHTS_RESULT');
  return message.insights;
}

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
});

describe('parseWordLog', () => {
  it('keeps only valid positive entries and drops malformed ones', () => {
    expect(
      parseWordLog([
        { date: '2024-03-09', words: 12 },
        { date: '', words: 5 },
        { date: '2024-03-08', words: -2 },
        { date: '2024-03-07', words: Number.NaN },
        { date: '2024-03-06', words: Infinity },
        { date: '2024-03-05', words: 'ten' },
        null,
        'garbage',
      ]),
    ).toEqual([{ date: '2024-03-09', words: 12 }]);
  });

  it('returns an empty array for non-array input', () => {
    expect(parseWordLog(undefined)).toEqual([]);
    expect(parseWordLog({ date: '2024-03-10', words: 1 })).toEqual([]);
  });
});

describe('word-log persistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(localDate(2024, 2, 10));
  });

  it('rehydrates persisted words on startup and stays restart-safe', async () => {
    // A previous session left 30 words recorded on yesterday.
    const storage = createMemoryStorage({
      [WORD_LOG_KEY]: [{ date: '2024-03-09', words: 30 }],
    });
    const first = createBackground({ storage });

    const before = await first.handle({ type: 'GET_ANALYTICS' });
    expect(before?.type).toBe('ANALYTICS_RESULT');
    if (before?.type !== 'ANALYTICS_RESULT') return;
    expect(before.analytics.weekly).toHaveLength(7);
    expect(before.analytics.weekly[5]).toEqual({ date: '2024-03-09', words: 30 });
    expect(before.analytics.todayWords).toBe(0);

    // A real check records today's words and persists the whole log.
    await first.handle({ type: 'INSIGHTS_REQUEST', requestId: 'a', text: 'hello world today' });

    const persisted = (await storage.get(WORD_LOG_KEY))[WORD_LOG_KEY];
    expect(persisted).toEqual([
      { date: '2024-03-09', words: 30 },
      { date: '2024-03-10', words: 3 },
    ]);

    // A fresh controller (service-worker restart) restores both days.
    const restarted = createBackground({ storage });
    const after = await restarted.handle({ type: 'GET_ANALYTICS' });
    expect(after?.type).toBe('ANALYTICS_RESULT');
    if (after?.type !== 'ANALYTICS_RESULT') return;
    expect(after.analytics.weekly[5]).toEqual({ date: '2024-03-09', words: 30 });
    expect(after.analytics.todayWords).toBe(3);
  });

  it('records words from real checks (CHECK_REQUEST) and persists them', async () => {
    const storage = createMemoryStorage();
    const setSpy = vi.spyOn(storage, 'set');
    const background = createBackground({
      storage,
      check: (context: CheckContext) => ({ text: context.text, issues: [] }),
      debounceMs: 50,
    });

    const pending = background.handle({
      type: 'CHECK_REQUEST',
      requestId: 'c1',
      text: 'one two three four',
    });
    await vi.advanceTimersByTimeAsync(50);
    await expect(pending).resolves.toEqual({
      type: 'CHECK_RESULT',
      requestId: 'c1',
      issues: [],
    });

    expect(setSpy).toHaveBeenCalledWith({
      [WORD_LOG_KEY]: [{ date: '2024-03-10', words: 4 }],
    });
    const analytics = await background.handle({ type: 'GET_ANALYTICS' });
    expect(analytics?.type).toBe('ANALYTICS_RESULT');
    if (analytics?.type !== 'ANALYTICS_RESULT') return;
    expect(analytics.analytics.todayWords).toBe(4);
  });

  it('returns a finite, empty analytics summary with no stored log', async () => {
    const background = createBackground({ storage: createMemoryStorage() });
    const response = await background.handle({ type: 'GET_ANALYTICS' });
    expect(response?.type).toBe('ANALYTICS_RESULT');
    if (response?.type !== 'ANALYTICS_RESULT') return;

    const { analytics } = response;
    expect(analytics.weekly).toHaveLength(7);
    expect(analytics.weekly.every((day) => Number.isFinite(day.words) && day.words === 0)).toBe(
      true,
    );
    expect(analytics.streak).toBe(0);
    expect(analytics.todayWords).toBe(0);
  });

  it('stays finite and never throws when storage reads fail', async () => {
    const failing: StorageLike = {
      get: () => Promise.reject(new Error('unavailable')),
      set: () => Promise.reject(new Error('unavailable')),
    };
    const background = createBackground({ storage: failing });

    await expect(background.handle({ type: 'GET_ANALYTICS' })).resolves.toEqual({
      type: 'ANALYTICS_RESULT',
      analytics: currentAnalytics(),
    });
    const insights = insightsFrom(
      await background.handle({ type: 'INSIGHTS_REQUEST', requestId: 'f', text: 'hello' }),
    );
    expect(isFiniteInsights(insights)).toBe(true);
  });
});

describe('analytics counts only newly typed words', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(localDate(2024, 2, 10));
  });

  async function flushCheck(
    background: ReturnType<typeof createBackground>,
    requestId: string,
    text: string,
  ): Promise<void> {
    const pending = background.handle({ type: 'CHECK_REQUEST', requestId, text });
    await vi.advanceTimersByTimeAsync(10);
    await pending;
  }

  it('records only the positive delta as a document grows', async () => {
    const storage = createMemoryStorage();
    const background = createBackground({
      storage,
      check: (context: CheckContext) => ({ text: context.text, issues: [] }),
      debounceMs: 10,
    });

    await flushCheck(background, 'c1', 'one two three four');
    await flushCheck(background, 'c2', 'one two three four five');

    // Was 4 + 5 = 9 words before the fix; only the 1 new word is counted.
    expect((await storage.get(WORD_LOG_KEY))[WORD_LOG_KEY]).toEqual([
      { date: '2024-03-10', words: 5 },
    ]);
  });

  it('de-duplicates CHECK and INSIGHTS for the same text', async () => {
    const storage = createMemoryStorage();
    const background = createBackground({
      storage,
      check: (context: CheckContext) => ({ text: context.text, issues: [] }),
      debounceMs: 10,
    });

    await flushCheck(background, 'c1', 'one two three four');
    await background.handle({
      type: 'INSIGHTS_REQUEST',
      requestId: 'i1',
      text: 'one two three four',
    });

    // The same string is counted once, not twice (was 8 before the fix).
    expect((await storage.get(WORD_LOG_KEY))[WORD_LOG_KEY]).toEqual([
      { date: '2024-03-10', words: 4 },
    ]);
  });

  it('records the full word count for a genuinely new document', async () => {
    const storage = createMemoryStorage();
    const background = createBackground({
      storage,
      check: (context: CheckContext) => ({ text: context.text, issues: [] }),
      debounceMs: 10,
    });

    await flushCheck(background, 'c1', 'one two three four five');
    await flushCheck(background, 'c2', 'alpha beta gamma');

    // A replaced document records its full count rather than a negative delta.
    expect((await storage.get(WORD_LOG_KEY))[WORD_LOG_KEY]).toEqual([
      { date: '2024-03-10', words: 8 },
    ]);
  });

  it('keeps dedupe state in memory only, not in the persisted word log', async () => {
    const storage = createMemoryStorage();
    const first = createBackground({
      storage,
      check: (context: CheckContext) => ({ text: context.text, issues: [] }),
      debounceMs: 10,
    });
    await flushCheck(first, 'c1', 'one two three four');

    // A restarted controller has no in-memory dedupe state, so the same text
    // is counted again from the persisted log (4 + 4 = 8).
    const restarted = createBackground({
      storage,
      check: (context: CheckContext) => ({ text: context.text, issues: [] }),
      debounceMs: 10,
    });
    await flushCheck(restarted, 'c2', 'one two three four');

    expect((await storage.get(WORD_LOG_KEY))[WORD_LOG_KEY]).toEqual([
      { date: '2024-03-10', words: 8 },
    ]);
  });
});

describe('analytics in INSIGHTS_RESULT', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(localDate(2024, 2, 10));
  });

  it('attaches a finite analytics summary to a successful insights payload', async () => {
    const background = createBackground({ storage: createMemoryStorage() });
    const insights = insightsFrom(
      await background.handle({
        type: 'INSIGHTS_REQUEST',
        requestId: 'i1',
        text: 'This is is a test.',
      }),
    );

    expect(isFiniteInsights(insights)).toBe(true);
    expect(insights.analytics).toBeDefined();
    const analytics = insights.analytics;
    if (!analytics) throw new Error('expected analytics');
    expect(analytics.weekly).toHaveLength(7);
    expect(Number.isFinite(analytics.streak)).toBe(true);
    expect(Number.isFinite(analytics.todayWords)).toBe(true);
    expect(analytics.todayWords).toBeGreaterThan(0);
    expect(analytics.weekly.every((day) => Number.isFinite(day.words))).toBe(true);
  });

  it('does not alter the default settings contract', async () => {
    const background = createBackground({ storage: createMemoryStorage() });
    await expect(background.handle({ type: 'GET_SETTINGS' })).resolves.toEqual({
      type: 'SETTINGS_RESULT',
      settings: DEFAULT_SETTINGS,
    });
  });
});

describe('EDITOR_TEXT forwarding', () => {
  const message: Message = { type: 'EDITOR_TEXT', text: 'live editor text' };

  it('broadcasts through the injected runtime port and returns no reply', async () => {
    const sendMessage = vi.fn(() => Promise.resolve());
    const background = createBackground({
      storage: createMemoryStorage(),
      runtimeSend: { sendMessage },
    });

    await expect(background.handle(message)).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(message);
  });

  it('falls back to the global chrome.runtime.sendMessage when no port is injected', async () => {
    const sendMessage = vi.fn(() => Promise.resolve());
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: { sendMessage },
    };
    const background = createBackground({ storage: createMemoryStorage() });

    await expect(background.handle(message)).resolves.toBeUndefined();
    expect(sendMessage).toHaveBeenCalledWith(message);
  });

  it('does nothing when there is no runtime port and swallows port errors', async () => {
    const noPort = createBackground({ storage: createMemoryStorage() });
    await expect(noPort.handle(message)).resolves.toBeUndefined();

    const failing = createBackground({
      storage: createMemoryStorage(),
      runtimeSend: { sendMessage: () => Promise.reject(new Error('no receivers')) },
    });
    await expect(failing.handle(message)).resolves.toBeUndefined();
  });
});
