/**
 * State container for the Quill side panel.
 *
 * The store is deliberately framework-free and transport-agnostic: it keeps a
 * small immutable snapshot, sends contract messages through an injected sink,
 * and notifies subscribers when the snapshot changes. All work is local and
 * deterministic — there is no model, no network and no AI code here.
 */
import type {
  AnalyticsSummary,
  Category,
  InsightsPayload,
  Issue,
  TextStats,
  WritingGoals,
} from '@quill/core';
import type { Message } from '@quill/extension/shared/messages';
import { humanizeText, type HumanizeResult } from '@quill/core/humanize';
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

/** Outcome of the most recent "Make it sound human" action, shown in the panel. */
export interface HumanizeStatus {
  changed: boolean;
  changeCount: number;
}

export interface SidepanelState {
  /**
   * Text currently being checked/rendered. It normally mirrors the active
   * editor (fed by `EDITOR_TEXT`); the panel's own text box overrides it.
   */
  text: string;
  issues: Issue[];
  insights: InsightsPayload | null;
  /** Persisted activity summary, from INSIGHTS_RESULT or ANALYTICS_RESULT. */
  analytics: AnalyticsSummary | null;
  goals: WritingGoals;
  activeCategory: CategoryFilter;
}

export interface SidepanelStoreOptions {
  send: SendMessage;
  initialGoals: WritingGoals;
  initialText?: string;
  /** Debounce for automatic checks triggered by `EDITOR_TEXT` (ms). */
  editorDebounceMs?: number;
  /** Invoked when the user accepts a fix; the panel cannot edit the editor. */
  onAccept?: (issue: Issue, value: string | undefined) => void;
  /** Injectable offline transformer; defaults to the core humanize function. */
  humanizeText?: (text: string) => HumanizeResult;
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
  /** Ask the page for the text of the box last written in. */
  loadEditorText(tabId?: number): Promise<void>;
  /** Load persisted goals via the settings contract. */
  loadGoals(): Promise<void>;
  /** Request the persisted activity summary on load. */
  loadAnalytics(): Promise<void>;
  setCategory(category: CategoryFilter): void;
  setGoal<K extends keyof WritingGoals>(key: K, value: WritingGoals[K]): void;
  acceptIssue(issue: Issue, value?: string): void;
  ignoreIssue(issue: Issue): void;
  /** Suppress every occurrence of an issue in this result, not just one. */
  ignoreIssueEverywhere(issue: Issue): void;
  /** Restore an accepted issue locally and ask for the text to be reverted. */
  restoreIssue(issue: Issue, value: string, index: number): void;
  /** Rewrite the whole document and report what the offline transformer did. */
  humanizeDocument(): Promise<HumanizeStatus>;
  /** Restore the document to the text from before the last humanize. */
  undoHumanize(): Promise<void>;
  /** Cancel any queued automatic check (e.g. when the panel is torn down). */
  dispose(): void;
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

/** Total words recorded across the persisted weekly log; never NaN. */
export function weeklyWordTotal(analytics: AnalyticsSummary | null): number {
  if (!analytics || !Array.isArray(analytics.weekly)) return 0;
  return analytics.weekly.reduce((sum, day) => {
    return sum + (Number.isFinite(day.words) ? day.words : 0);
  }, 0);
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
  const humanize = options.humanizeText ?? humanizeText;
  /** Text before/after the last humanize, kept for a verified whole-doc undo. */
  let humanizeSnapshot: { previousText: string; newText: string } | null = null;
  const editorDebounceMs =
    typeof options.editorDebounceMs === 'number' && options.editorDebounceMs >= 0
      ? options.editorDebounceMs
      : 120;
  const listeners = new Set<(state: SidepanelState) => void>();
  let requestSeq = 0;
  /**
   * requestId -> text for every CHECK_REQUEST still awaiting its result. This
   * lets us correlate an incoming CHECK_RESULT with the text it was issued
   * for, so a late reply for older text cannot overwrite the current issues.
   */
  const pendingChecks = new Map<string, string>();
  /** True once the user typed in the panel, which overrides the live editor. */
  let manualOverride = false;
  let editorTimer: ReturnType<typeof setTimeout> | undefined;

  let state: SidepanelState = {
    text: options.initialText ?? '',
    issues: [],
    insights: null,
    analytics: null,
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
        const expectedText = pendingChecks.get(message.requestId);
        if (expectedText !== undefined) {
          // Correlation available: consume the entry and trust the reply only
          // when it belongs to the text currently shown in the panel.
          pendingChecks.delete(message.requestId);
          if (expectedText !== state.text) break;
        } else if (manualOverride) {
          // An uncorrelated result (e.g. a broadcast from an older editor
          // check) must not overwrite the panel's own text while overriding.
          break;
        }
        // No correlation available and not overriding: the result is
        // consistent with the editor text the panel is following.
        const next = Array.isArray(message.issues) ? [...message.issues] : [];
        changed = true;
        state = { ...state, issues: next };
        break;
      }
      case 'INSIGHTS_RESULT': {
        changed = true;
        // The background may attach the persisted activity summary to an
        // insights reply; keep any previously loaded summary otherwise.
        const analytics = message.insights?.analytics ?? state.analytics;
        state = { ...state, insights: message.insights ?? null, analytics };
        break;
      }
      case 'ANALYTICS_RESULT':
        changed = true;
        state = { ...state, analytics: message.analytics ?? null };
        break;
      case 'EDITOR_TEXT': {
        // A mirror of the active editor. Never echo it back: this only feeds a
        // local CHECK_REQUEST / INSIGHTS_REQUEST pair, so no message loop can
        // form. The panel's own text box, once used, stays the override.
        if (manualOverride) break;
        const incoming = typeof message.text === 'string' ? message.text : '';
        if (incoming === state.text) break;
        changed = true;
        state = { ...state, text: incoming };
        scheduleEditorCheck(incoming);
        break;
      }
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

  /**
   * Send a CHECK_REQUEST, remembering which text it was issued for. The entry
   * is consumed by the correlated CHECK_RESULT; if no result arrives (e.g. the
   * send failed) it is dropped so it can never be applied late and the map
   * cannot grow for the life of the panel.
   */
  async function dispatchCheck(text: string): Promise<void> {
    const requestId = nextRequestId();
    pendingChecks.set(requestId, text);
    try {
      await dispatch({ type: 'CHECK_REQUEST', requestId, text });
    } finally {
      pendingChecks.delete(requestId);
    }
  }

  /** Ask the background for a fresh issue list and insights for one text. */
  async function runCheckForText(text: string): Promise<void> {
    await Promise.all([
      dispatchCheck(text),
      dispatch({ type: 'INSIGHTS_REQUEST', requestId: nextRequestId(), text }),
    ]);
  }

  function cancelEditorCheck(): void {
    if (editorTimer !== undefined) {
      clearTimeout(editorTimer);
      editorTimer = undefined;
    }
  }

  /**
   * Debounce automatic checks driven by the live editor. Only the newest text
   * is checked; the captured `text` is used so a later manual edit cannot make
   * a queued check run against stale content.
   */
  function scheduleEditorCheck(text: string): void {
    cancelEditorCheck();
    editorTimer = setTimeout(() => {
      editorTimer = undefined;
      void runCheckForText(text);
    }, editorDebounceMs);
  }

  async function check(): Promise<void> {
    await runCheckForText(state.text);
  }

  async function refreshInsights(): Promise<void> {
    await dispatch({ type: 'INSIGHTS_REQUEST', requestId: nextRequestId(), text: state.text });
  }

  /** Show what is already written in the page; it answers with EDITOR_TEXT. */
  async function loadEditorText(tabId?: number): Promise<void> {
    await dispatch(
      tabId === undefined ? { type: 'GET_EDITOR_TEXT' } : { type: 'GET_EDITOR_TEXT', tabId },
    );
  }

  async function loadGoals(): Promise<void> {
    await dispatch({ type: 'GET_SETTINGS' });
  }

  async function loadAnalytics(): Promise<void> {
    await dispatch({ type: 'GET_ANALYTICS' });
  }

  function setText(text: string): void {
    if (state.text === text) return;
    // Typing in the panel deliberately takes precedence over the editor mirror
    // and cancels any queued automatic check. Emptying the box hands it back.
    manualOverride = text !== '';
    cancelEditorCheck();
    // Taking manual control of the text invalidates any remembered rewrite.
    humanizeSnapshot = null;
    state = { ...state, text };
    notify();
    if (!manualOverride) void loadEditorText();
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
    // refresh both with the text the panel currently holds. Correlate this
    // check too, so its reply cannot race with another in-flight check.
    void dispatchCheck(state.text);
    void refreshInsights();
  }

  /** Change text typed or pasted into the panel itself; the page has no part in it. */
  function editOwnText(start: number, expected: string, value: string): void {
    const { text } = state;
    if (text.slice(start, start + expected.length) !== expected) return;
    state = { ...state, text: text.slice(0, start) + value + text.slice(start + expected.length) };
    notify();
    void runCheckForText(state.text);
  }

  function acceptIssue(issue: Issue, value?: string): void {
    const chosen = value ?? issue.replacements[0]?.value;
    // Always dismiss the card locally, even when there is no fix to apply.
    state = { ...state, issues: state.issues.filter((item) => !sameIssue(item, issue)) };
    notify();

    if (chosen !== undefined && manualOverride) {
      editOwnText(issue.start, issue.original, chosen);
    } else if (chosen !== undefined) {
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

  /**
   * "Ignore everywhere" suppresses the whole rule (persisted by the background)
   * so it works for grammar/style too. Word issues additionally go into the
   * local personal dictionary so the speller stops flagging that exact word.
   */
  function ignoreIssueEverywhere(issue: Issue): void {
    void dispatch({ type: 'IGNORE_RULE', ruleId: issue.ruleId });
    if (issue.category === 'spelling' || issue.category === 'capitalization') {
      void dispatch({ type: 'ADD_WORD', word: issue.original });
    }
    state = {
      ...state,
      issues: state.issues.filter(
        (item) => !(item.ruleId === issue.ruleId && item.original === issue.original),
      ),
    };
    notify();
  }

  /**
   * Undo for the side panel: put the issue back in the visible list and ask the
   * content script to restore the original text through the same safe edit
   * path used for accepts, but verifying the replacement text this time.
   */
  function restoreIssue(issue: Issue, value: string, index: number): void {
    if (state.issues.some((item) => sameIssue(item, issue))) return;
    if (manualOverride) {
      editOwnText(issue.start, value, issue.original);
      return;
    }
    void dispatch({
      type: 'UNDO_REPLACEMENT',
      ruleId: issue.ruleId,
      start: issue.start,
      end: issue.start + value.length,
      value: issue.original,
    });
    const next = [...state.issues];
    next.splice(Math.max(0, Math.min(index, next.length)), 0, issue);
    state = { ...state, issues: next };
    notify();
  }

  /**
   * Run the offline rule-based rewrite over the whole panel text. Nothing
   * leaves the device. When the text changed we remember both versions so undo
   * can ask the content script to restore the exact original, and dispatch one
   * REPLACE_DOCUMENT carrying the expected text for a safe, verified apply.
   */
  async function humanizeDocument(): Promise<HumanizeStatus> {
    const previousText = state.text;
    let result: HumanizeResult;
    try {
      result = humanize(previousText);
    } catch {
      return { changed: false, changeCount: 0 };
    }

    const changeCount = Array.isArray(result?.changes) ? result.changes.length : 0;
    const status: HumanizeStatus = { changed: result?.changed === true, changeCount };
    if (status.changed && typeof result?.text === 'string') {
      humanizeSnapshot = { previousText, newText: result.text };
      if (manualOverride) {
        editOwnText(0, previousText, result.text);
        return status;
      }
      await dispatch({
        type: 'REPLACE_DOCUMENT',
        expectedText: previousText,
        text: result.text,
      });
    }
    return status;
  }

  /** Dispatch the inverse REPLACE_DOCUMENT and forget the remembered rewrite. */
  async function undoHumanize(): Promise<void> {
    const snapshot = humanizeSnapshot;
    if (!snapshot) return;
    humanizeSnapshot = null;
    if (manualOverride) {
      if (state.text === snapshot.newText) editOwnText(0, snapshot.newText, snapshot.previousText);
      return;
    }
    await dispatch({
      type: 'REPLACE_DOCUMENT',
      expectedText: snapshot.newText,
      text: snapshot.previousText,
    });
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
    loadEditorText,
    loadGoals,
    loadAnalytics,
    setCategory,
    setGoal,
    acceptIssue,
    ignoreIssue,
    ignoreIssueEverywhere,
    restoreIssue,
    humanizeDocument,
    undoHumanize,
    dispose() {
      cancelEditorCheck();
      pendingChecks.clear();
      humanizeSnapshot = null;
    },
  };
}
