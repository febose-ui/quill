import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsSummary, InsightsPayload, Issue, WritingGoals } from '@quill/core';
import { DEFAULT_SETTINGS, type Message } from '@quill/extension/shared/messages';
import { sampleAnalytics, sampleGoals, sampleInsights, sampleIssues } from './fixtures';
import type { SendMessage } from './messages';
import {
  clampPercent,
  createSidepanelStore,
  dailyWordProgress,
  formatReadingTime,
  visibleIssues,
  weeklyWordTotal,
} from './store';

interface HarnessOptions {
  goals?: WritingGoals;
  insights?: InsightsPayload | null;
  issues?: Issue[];
  analytics?: AnalyticsSummary | null;
  editorDebounceMs?: number;
}

function setup(options: HarnessOptions = {}) {
  const sent: Message[] = [];
  const send: SendMessage = async (message) => {
    sent.push(message);
    switch (message.type) {
      case 'CHECK_REQUEST':
        return { type: 'CHECK_RESULT', requestId: message.requestId, issues: options.issues ?? [] };
      case 'INSIGHTS_REQUEST':
        return options.insights === null
          ? undefined
          : {
              type: 'INSIGHTS_RESULT',
              requestId: message.requestId,
              insights: options.insights ?? sampleInsights,
            };
      case 'GET_SETTINGS':
        return {
          type: 'SETTINGS_RESULT',
          settings: { ...DEFAULT_SETTINGS, goals: options.goals ?? sampleGoals },
        };
      case 'GET_ANALYTICS':
        return options.analytics === null
          ? undefined
          : { type: 'ANALYTICS_RESULT', analytics: options.analytics ?? sampleAnalytics };
      default:
        return undefined;
    }
  };

  const accepted: Array<{ issue: Issue; value: string | undefined }> = [];
  const store = createSidepanelStore({
    send,
    initialGoals: options.goals ?? sampleGoals,
    editorDebounceMs: options.editorDebounceMs,
    onAccept: (issue, value) => accepted.push({ issue, value }),
  });
  return { store, sent, accepted };
}

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing fixture value');
  return value;
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createSidepanelStore', () => {
  it('starts with a usable empty state', () => {
    const { store } = setup();
    expect(store.getState()).toEqual({
      text: '',
      issues: [],
      insights: null,
      analytics: null,
      goals: sampleGoals,
      activeCategory: 'all',
    });
  });

  it('sends CHECK_REQUEST and INSIGHTS_REQUEST with the current text and applies replies', async () => {
    const { store, sent } = setup({ issues: sampleIssues, insights: sampleInsights });
    store.setText('hello world');
    await store.check();

    expect(sent).toContainEqual({
      type: 'CHECK_REQUEST',
      requestId: expect.any(String),
      text: 'hello world',
    });
    expect(sent).toContainEqual({
      type: 'INSIGHTS_REQUEST',
      requestId: expect.any(String),
      text: 'hello world',
    });
    expect(store.getState().issues).toEqual(sampleIssues);
    expect(store.getState().insights).toEqual(sampleInsights);
  });

  it('reacts to inbound CHECK_RESULT and INSIGHTS_RESULT messages', () => {
    const { store } = setup();
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
    store.handleMessage({ type: 'INSIGHTS_RESULT', requestId: 'r2', insights: sampleInsights });
    expect(store.getState().issues).toEqual(sampleIssues);
    expect(store.getState().insights).toEqual(sampleInsights);
  });

  it('loads persisted goals from SETTINGS_RESULT', async () => {
    const goals: WritingGoals = { ...sampleGoals, formality: 'formal', audience: 'business' };
    const { store } = setup({ goals });
    await store.loadGoals();
    expect(store.getState().goals).toEqual(goals);
  });

  it('emits SET_GOALS with a patch and refreshes insights when a goal changes', async () => {
    const { store, sent } = setup();
    store.setGoal('intent', 'persuade');
    await flush();

    expect(sent).toContainEqual({ type: 'SET_GOALS', patch: { intent: 'persuade' } });
    expect(sent.filter((message) => message.type === 'INSIGHTS_REQUEST').length).toBeGreaterThan(0);
    expect(store.getState().goals.intent).toBe('persuade');
  });

  it('emits IGNORE_ISSUE with the issue coordinates and removes it locally', async () => {
    const { store, sent } = setup();
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
    const first = must(sampleIssues[0]);

    store.ignoreIssue(first);
    await flush();

    expect(sent).toContainEqual({
      type: 'IGNORE_ISSUE',
      ruleId: first.ruleId,
      start: first.start,
      end: first.end,
    });
    expect(store.getState().issues).toHaveLength(sampleIssues.length - 1);
  });

  it('emits APPLY_REPLACEMENT with the chosen value and removes the issue locally', () => {
    const { store, sent, accepted } = setup();
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
    const first = must(sampleIssues[0]);

    store.acceptIssue(first, 'the');

    expect(sent).toContainEqual({
      type: 'APPLY_REPLACEMENT',
      ruleId: first.ruleId,
      start: first.start,
      end: first.end,
      value: 'the',
    });
    expect(store.getState().issues).toHaveLength(sampleIssues.length - 1);
    expect(accepted).toEqual([{ issue: first, value: 'the' }]);
    expect(sent.filter((message) => message.type === 'IGNORE_ISSUE')).toHaveLength(0);
  });

  it('falls back to the first replacement when Accept has no explicit value', () => {
    const { store, sent } = setup();
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
    const first = must(sampleIssues[0]);

    store.acceptIssue(first);

    expect(sent).toContainEqual({
      type: 'APPLY_REPLACEMENT',
      ruleId: first.ruleId,
      start: first.start,
      end: first.end,
      value: 'the',
    });
  });

  it('dismisses an informational issue locally without emitting APPLY_REPLACEMENT', () => {
    const { store, sent } = setup();
    const noFix = must(sampleIssues[2]);
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r3', issues: [noFix] });

    store.acceptIssue(noFix);

    expect(sent.filter((message) => message.type === 'APPLY_REPLACEMENT')).toHaveLength(0);
    expect(store.getState().issues).toHaveLength(0);
  });

  it('notifies subscribers and supports unsubscribe', () => {
    const { store } = setup();
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });
    store.setText('abc');
    store.setCategory('grammar');
    expect(calls).toBe(2);
    unsubscribe();
    store.setText('abcd');
    expect(calls).toBe(2);
  });
});

describe('live editor mirror', () => {
  it('checks external EDITOR_TEXT and applies the real replies without echoing EDITOR_TEXT', async () => {
    const { store, sent } = setup({
      editorDebounceMs: 0,
      issues: sampleIssues,
      insights: sampleInsights,
    });

    store.handleMessage({ type: 'EDITOR_TEXT', text: 'the the recieve' });
    await flush();

    expect(store.getState().text).toBe('the the recieve');
    expect(sent).toContainEqual({
      type: 'CHECK_REQUEST',
      requestId: expect.any(String),
      text: 'the the recieve',
    });
    expect(sent).toContainEqual({
      type: 'INSIGHTS_REQUEST',
      requestId: expect.any(String),
      text: 'the the recieve',
    });
    expect(store.getState().issues).toEqual(sampleIssues);
    expect(store.getState().insights).toEqual(sampleInsights);

    // Applying CHECK_RESULT / INSIGHTS_RESULT must not feed EDITOR_TEXT back in,
    // and a single mirror must produce exactly one check (no message loop).
    expect(sent.some((message) => message.type === 'EDITOR_TEXT')).toBe(false);
    expect(sent.filter((message) => message.type === 'CHECK_REQUEST')).toHaveLength(1);
    store.dispose();
  });

  it('debounces rapid EDITOR_TEXT messages and checks only the newest text', async () => {
    vi.useFakeTimers();
    const { store, sent } = setup({ editorDebounceMs: 100 });

    store.handleMessage({ type: 'EDITOR_TEXT', text: 'first' });
    store.handleMessage({ type: 'EDITOR_TEXT', text: 'second version' });
    store.handleMessage({ type: 'EDITOR_TEXT', text: 'third and newest' });
    await vi.advanceTimersByTimeAsync(100);

    expect(sent.filter((message) => message.type === 'CHECK_REQUEST')).toHaveLength(1);
    expect(sent).toContainEqual({
      type: 'CHECK_REQUEST',
      requestId: expect.any(String),
      text: 'third and newest',
    });
    store.dispose();
  });

  it('lets the panel text box override later editor mirrors', async () => {
    const { store, sent } = setup({ editorDebounceMs: 0 });

    store.handleMessage({ type: 'EDITOR_TEXT', text: 'from the editor' });
    await flush();
    store.setText('typed in the panel');
    sent.length = 0;

    store.handleMessage({ type: 'EDITOR_TEXT', text: 'new editor text' });
    await flush();

    expect(store.getState().text).toBe('typed in the panel');
    expect(sent.some((message) => message.type === 'CHECK_REQUEST')).toBe(false);
    store.dispose();
  });

  it('requests and displays the persisted analytics summary on load', async () => {
    const { store, sent } = setup();
    await store.loadAnalytics();
    expect(sent).toContainEqual({ type: 'GET_ANALYTICS' });
    expect(store.getState().analytics).toEqual(sampleAnalytics);
  });

  it('stores an ANALYTICS_RESULT broadcast', () => {
    const { store } = setup();
    store.handleMessage({ type: 'ANALYTICS_RESULT', analytics: sampleAnalytics });
    expect(store.getState().analytics).toEqual(sampleAnalytics);
  });

  it('uses the analytics attached to an INSIGHTS_RESULT when present', () => {
    const { store } = setup();
    store.handleMessage({
      type: 'INSIGHTS_RESULT',
      requestId: 'r1',
      insights: { ...sampleInsights, analytics: sampleAnalytics },
    });
    expect(store.getState().analytics).toEqual(sampleAnalytics);
  });
});

describe('side panel helpers', () => {
  it('clamps percentages and replaces NaN', () => {
    expect(clampPercent(-4)).toBe(0);
    expect(clampPercent(150)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
    expect(clampPercent(42.6)).toBe(42.6);
  });

  it('computes daily word progress from stats and goals', () => {
    expect(dailyWordProgress(null, sampleGoals)).toBe(0);
    expect(dailyWordProgress(sampleInsights.stats, sampleGoals)).toBe(50);
    expect(dailyWordProgress(sampleInsights.stats, { ...sampleGoals, dailyWordGoal: 0 })).toBe(100);
  });

  it('formats reading time', () => {
    expect(formatReadingTime(0)).toBe('0 min');
    expect(formatReadingTime(1.2)).toBe('2 min');
    expect(formatReadingTime(Number.NaN)).toBe('0 min');
  });

  it('sums weekly words and tolerates malformed analytics', () => {
    expect(weeklyWordTotal(sampleAnalytics)).toBe(940);
    expect(weeklyWordTotal(null)).toBe(0);
    expect(
      weeklyWordTotal({
        weekly: [{ date: '2026-11-16', words: Number.NaN }],
        streak: 0,
        todayWords: 0,
      }),
    ).toBe(0);
  });

  it('filters visible issues by the active category', () => {
    const state = {
      text: '',
      issues: sampleIssues,
      insights: sampleInsights,
      analytics: null,
      goals: sampleGoals,
      activeCategory: 'spelling' as const,
    };
    expect(visibleIssues(state).map((issue) => issue.ruleId)).toEqual(['spell-misspelling']);
    expect(visibleIssues({ ...state, activeCategory: 'all' })).toHaveLength(3);
  });
});
