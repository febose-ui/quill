/**
 * State container for the Quill side panel.
 *
 * The store is deliberately framework-free and transport-agnostic: it keeps a
 * small immutable snapshot, sends contract messages through an injected sink,
 * and notifies subscribers when the snapshot changes. All work is local and
 * deterministic — there is no model, no network and no AI code here.
 */
import type { Category, InsightsPayload, Issue, TextStats, WritingGoals } from '@quill/core';
import type { Message } from '@quill/extension/shared/messages';
import type { SendMessage } from './messages';

/** Categories shown as issue filters, plus the "all" pseudo-category. */
export const CATEGORIES: readonly Category[] = [
  'spelling',
  'grammar',
  'style',
  'punctuation',
  'capitalization',
  'readability',
];

export type CategoryFilter = Category | 'all';

/** The single literal shown wherever an AI feature would appear. */
export const AI_NOT_CONNECTED = 'AI not connected';

export interface SidepanelState {
  /** Text currently held by the panel (edited in its own text box). */
  text: string;
  issues: Issue[];
  insights: InsightsPayload | null;
  goals: WritingGoals;
  activeCategory: CategoryFilter;
}

export interface SidepanelStoreOptions {
  send: SendMessage;
  initialGoals: WritingGoals;
  initialText?: string;
  /** Invoked when the user accepts a fix; the panel cannot edit the editor. */
  onAccept?: (issue: Issue, value: string | undefined) => void;
}

export interface SidepanelStore {
  getState(): SidepanelState;
  subscribe(listener: (state: SidepanelState) => void): () => void;
  /** Feed an inbound (broadcast or replied) contract message into the panel. */
  handleMessage(message: Message): void;
  setText(text: string): void;
  /** Request a fresh issue check and a fresh insights payload for `text`. */
  check(): Promise<void>;
  /** Request only a fresh insights payload. */
  refreshInsights(): Promise<void>;
  /** Load persisted goals via the settings contract. */
  loadGoals(): Promise<void>;
  setCategory(category: CategoryFilter): void;
  setGoal<K extends keyof WritingGoals>(key: K, value: WritingGoals[K]): void;
  acceptIssue(issue: Issue, value?: string): void;
  ignoreIssue(issue: Issue): void;
}

/** Clamp a number into the 0–100 percentage range, replacing NaN with 0. */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

/** Percentage of the daily word goal met by the current statistics. */
export function dailyWordProgress(stats: TextStats | null, goals: WritingGoals): number {
  if (!stats) return 0;
  const target = goals.dailyWordGoal > 0 ? goals.dailyWordGoal : 1;
  return clampPercent((stats.words / target) * 100);
}

/** Human-readable reading-time label; always finite and never negative. */
export function formatReadingTime(minutes: number): string {
  const rounded = Number.isFinite(minutes) && minutes > 0 ? Math.ceil(minutes) : 0;
  return `${rounded} min`;
}

/** Issues belonging to the currently selected category filter. */
export function visibleIssues(state: SidepanelState): Issue[] {
  if (state.activeCategory === 'all') return state.issues;
  return state.issues.filter((issue) => issue.category === state.activeCategory);
}

function sameIssue(a: Issue, b: Issue): boolean {
  return a.ruleId === b.ruleId && a.start === b.start && a.end === b.end;
}

/**
 * Build a side-panel store. The initial state is fully usable before any
 * message arrives: scores read as placeholders and the issue list is empty.
 */
export function createSidepanelStore(options: SidepanelStoreOptions): SidepanelStore {
  const { send, onAccept } = options;
  const listeners = new Set<(state: SidepanelState) => void>();
  let requestSeq = 0;

  let state: SidepanelState = {
    text: options.initialText ?? '',
    issues: [],
    insights: null,
    goals: { ...options.initialGoals },
    activeCategory: 'all',
  };

  function notify(): void {
    for (const listener of listeners) listener(state);
  }

  function nextRequestId(): string {
    requestSeq += 1;
    return `sidepanel-${requestSeq}`;
  }

  function handleMessage(message: Message): void {
    let changed = false;
    switch (message.type) {
      case 'CHECK_RESULT': {
        const next = Array.isArray(message.issues) ? [...message.issues] : [];
        changed = true;
        state = { ...state, issues: next };
        break;
      }
      case 'INSIGHTS_RESULT':
        changed = true;
        state = { ...state, insights: message.insights ?? null };
        break;
      case 'SETTINGS_RESULT': {
        const goals = message.settings?.goals;
        if (goals) {
          changed = true;
          state = { ...state, goals: { ...goals } };
        }
        break;
      }
      case 'AI_STATUS':
        // The AI seam is offline by design; the panel always shows the literal.
        break;
      default:
        break;
    }
    if (changed) notify();
  }

  /** Send a message; feed a synchronous/async reply back through the router. */
  async function dispatch(message: Message): Promise<void> {
    let reply: Message | undefined;
    try {
      reply = await send(message);
    } catch {
      reply = undefined;
    }
    if (reply) handleMessage(reply);
  }

  async function check(): Promise<void> {
    const text = state.text;
    await Promise.all([
      dispatch({ type: 'CHECK_REQUEST', requestId: nextRequestId(), text }),
      dispatch({ type: 'INSIGHTS_REQUEST', requestId: nextRequestId(), text }),
    ]);
  }

  async function refreshInsights(): Promise<void> {
    await dispatch({ type: 'INSIGHTS_REQUEST', requestId: nextRequestId(), text: state.text });
  }

  async function loadGoals(): Promise<void> {
    await dispatch({ type: 'GET_SETTINGS' });
  }

  function setText(text: string): void {
    if (state.text === text) return;
    state = { ...state, text };
    notify();
  }

  function setCategory(category: CategoryFilter): void {
    if (state.activeCategory === category) return;
    state = { ...state, activeCategory: category };
    notify();
  }

  function setGoal<K extends keyof WritingGoals>(key: K, value: WritingGoals[K]): void {
    const goals = { ...state.goals, [key]: value };
    state = { ...state, goals };
    notify();

    const patch = { [key]: value } as Partial<WritingGoals>;
    void dispatch({ type: 'SET_GOALS', patch });
    // Goals influence both which rules fire and the computed insights, so
    // refresh both with the text the panel currently holds.
    void dispatch({ type: 'CHECK_REQUEST', requestId: nextRequestId(), text: state.text });
    void refreshInsights();
  }

  function acceptIssue(issue: Issue, value?: string): void {
    const chosen = value ?? issue.replacements[0]?.value;
    // Always dismiss the card locally, even when there is no fix to apply.
    state = { ...state, issues: state.issues.filter((item) => !sameIssue(item, issue)) };
    notify();

    if (chosen !== undefined) {
      // The panel cannot edit the active editor itself: the background
      // forwards this message to the content script, which applies the edit
      // through the same safe path used by suggestion cards.
      void dispatch({
        type: 'APPLY_REPLACEMENT',
        ruleId: issue.ruleId,
        start: issue.start,
        end: issue.end,
        value: chosen,
      });
    }

    onAccept?.(issue, chosen);
  }

  function ignoreIssue(issue: Issue): void {
    void dispatch({
      type: 'IGNORE_ISSUE',
      ruleId: issue.ruleId,
      start: issue.start,
      end: issue.end,
    });
    state = { ...state, issues: state.issues.filter((item) => !sameIssue(item, issue)) };
    notify();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    handleMessage,
    setText,
    check,
    refreshInsights,
    loadGoals,
    setCategory,
    setGoal,
    acceptIssue,
    ignoreIssue,
  };
}
