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

interface HumanizeFake {
  text: string;
  changed: boolean;
  changes: Array<{ id: string; label: string; detail: string }>;
}

interface HarnessOptions {
  goals?: WritingGoals;
  insights?: InsightsPayload | null;
  issues?: Issue[];
  analytics?: AnalyticsSummary | null;
  editorDebounceMs?: number;
  initialText?: string;
  humanizeText?: (text: string) => HumanizeFake;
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
    initialText: options.initialText,
    editorDebounceMs: options.editorDebounceMs,
    humanizeText: options.humanizeText,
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

describe('CHECK_RESULT correlation', () => {
  const issuesForAaa = [must(sampleIssues[0])];
  const issuesForBbb = [must(sampleIssues[1])];

  it('applies a correlated CHECK_RESULT issued for the current text', async () => {
    const { store } = setup({ issues: sampleIssues });
    store.setText('current text');
    await store.check();
    expect(store.getState().issues).toEqual(sampleIssues);
  });

  it('fixes the text typed into the panel itself, and hands back to the page when emptied', async () => {
    const { store, sent } = setup({ initialText: '' });
    const issue = { ...sampleIssues[0]!, start: 7, end: 10, original: 'teh' };
    store.setText('I like teh plan.');
    store.acceptIssue(issue, 'the');
    expect(store.getState().text).toBe('I like the plan.');
    store.restoreIssue(issue, 'the', 0);
    expect(store.getState().text).toBe('I like teh plan.');
    expect(sent.some(({ type }) => /_REPLACEMENT$/.test(type))).toBe(false);

    store.setText('');
    expect(sent).toContainEqual({ type: 'GET_EDITOR_TEXT' });
    store.handleMessage({ type: 'EDITOR_TEXT', text: 'From the page.' });
    expect(store.getState().text).toBe('From the page.');
  });

  it('ignores a stale CHECK_RESULT from an older text after a manual check', async () => {
    let resolveAaa: (() => void) | undefined;
    const send: SendMessage = async (message) => {
      if (message.type === 'CHECK_REQUEST') {
        if (message.text === 'aaa') {
          return new Promise<Message>((resolve) => {
            resolveAaa = () =>
              resolve({
                type: 'CHECK_RESULT',
                requestId: message.requestId,
                issues: issuesForAaa,
              });
          });
        }
        return { type: 'CHECK_RESULT', requestId: message.requestId, issues: issuesForBbb };
      }
      return undefined;
    };
    const store = createSidepanelStore({
      send,
      initialGoals: sampleGoals,
      editorDebounceMs: 0,
    });

    // An editor-driven check for 'aaa' starts but its reply is delayed.
    store.handleMessage({ type: 'EDITOR_TEXT', text: 'aaa' });
    await flush();

    // The user overrides with their own text and runs an immediate check.
    store.setText('bbb');
    await store.check();
    expect(store.getState().text).toBe('bbb');
    expect(store.getState().issues).toEqual(issuesForBbb);

    // The old 'aaa' check finally replies; it must not clobber 'bbb' issues.
    if (!resolveAaa) throw new Error('Expected the aaa check to be dispatched');
    resolveAaa();
    await flush();

    expect(store.getState().text).toBe('bbb');
    expect(store.getState().issues).toEqual(issuesForBbb);
    store.dispose();
  });

  it('ignores an uncorrelated CHECK_RESULT while the panel text is an override', () => {
    const { store } = setup();
    store.setText('typed by the user');
    store.handleMessage({
      type: 'CHECK_RESULT',
      requestId: 'never-dispatched',
      issues: sampleIssues,
    });
    expect(store.getState().issues).toEqual([]);
  });

  it('still applies an uncorrelated CHECK_RESULT while following the editor', () => {
    const { store } = setup();
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });
    expect(store.getState().issues).toEqual(sampleIssues);
  });
});

describe('humanize document', () => {
  const change = { id: 'c1', label: 'Rewrite', detail: 'A rewrite' };

  it('dispatches REPLACE_DOCUMENT with the expected text and remembers an undo', async () => {
    const { store, sent } = setup({
      initialText: 'old text',
      humanizeText: () => ({ text: 'new text', changed: true, changes: [change] }),
    });

    await expect(store.humanizeDocument()).resolves.toEqual({ changed: true, changeCount: 1 });
    expect(sent).toContainEqual({
      type: 'REPLACE_DOCUMENT',
      expectedText: 'old text',
      text: 'new text',
    });
    // The panel text is not mutated locally; the content script owns the editor.
    expect(store.getState().text).toBe('old text');

    await store.undoHumanize();
    expect(sent).toContainEqual({
      type: 'REPLACE_DOCUMENT',
      expectedText: 'new text',
      text: 'old text',
    });
  });

  it('reports a zero-change status without dispatching when nothing changed', async () => {
    const { store, sent } = setup({
      initialText: 'clean text',
      humanizeText: (text) => ({ text, changed: false, changes: [] }),
    });

    await expect(store.humanizeDocument()).resolves.toEqual({ changed: false, changeCount: 0 });
    expect(sent.filter((message) => message.type === 'REPLACE_DOCUMENT')).toHaveLength(0);
  });

  it('counts every reported change in the returned status', async () => {
    const { store } = setup({
      initialText: 'first',
      humanizeText: () => ({
        text: 'second',
        changed: true,
        changes: [change, { ...change, id: 'c2' }],
      }),
    });

    await expect(store.humanizeDocument()).resolves.toEqual({ changed: true, changeCount: 2 });
  });

  it('does not dispatch for undo without a remembered rewrite', async () => {
    const { store, sent } = setup();
    await store.undoHumanize();
    expect(sent.filter((message) => message.type === 'REPLACE_DOCUMENT')).toHaveLength(0);
  });

  it('a second undo is a no-op', async () => {
    const { store, sent } = setup({
      initialText: 'a',
      humanizeText: () => ({ text: 'b', changed: true, changes: [change] }),
    });
    await store.humanizeDocument();
    await store.undoHumanize();
    await store.undoHumanize();

    expect(sent.filter((message) => message.type === 'REPLACE_DOCUMENT')).toHaveLength(2);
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
