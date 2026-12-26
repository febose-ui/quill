/**
 * Quill MV3 background service worker.
 *
 * All traffic is local `chrome.runtime` messaging; there is no HTTP, no
 * telemetry and no model code here. The module exports a testable controller
 * (`createBackground`) plus a small Chrome adapter, and self-registers when it
 * is loaded as the real service worker.
 *
 * Messages handled (see apps/extension/shared/messages.ts for the contract):
 *   CHECK_REQUEST    -> CHECK_RESULT    (debounced per requestId; independent callers)
 *   GET_SETTINGS     -> SETTINGS_RESULT
 *   SET_SETTINGS     -> SETTINGS_RESULT (patch applied and persisted)
 *   GET_GOALS        -> SETTINGS_RESULT (settings.goals ?? DEFAULT_GOALS)
 *   SET_GOALS        -> SETTINGS_RESULT (goals patch applied and persisted)
 *   INSIGHTS_REQUEST -> INSIGHTS_RESULT (real offline engine + core modules,
 *                      with a finite persisted analytics summary attached)
 *   APPLY_REPLACEMENT -> forwarded to the sender's tab, or the active tab (no reply body)
 *   UNDO_REPLACEMENT -> forwarded to the sender's tab, or the active tab (no reply body)
 *   REPLACE_DOCUMENT -> forwarded to the sender's tab, or the active tab (no reply body)
 *   ADD_WORD         -> SETTINGS_RESULT (persisted to personalDictionary)
 *   IGNORE_ISSUE     -> remembered in memory, then forwarded like the above so the page re-checks
 *   EDITOR_TEXT      -> no reply body   (mirrored to all local extension pages)
 *   GET_ANALYTICS    -> ANALYTICS_RESULT (persisted word log summary)
 *   AI_STATUS        -> { connected: false, label: 'AI not connected' }
 *
 * The daily word log is rehydrated from `chrome.storage.local` lazily (before
 * the first check / insights / analytics query) and persisted after each real
 * check. All transports are local Chrome messaging; no network is involved.
 */
import {
  DEFAULT_GOALS,
  DEFAULT_SETTINGS,
  isMessage,
  type Message,
  type Settings,
} from '@quill/extension/shared/messages';
import type {
  AnalyticsSummary,
  CheckContext,
  CheckResult,
  DailyWords,
  InsightsPayload,
  Issue,
  PersonalDictionary,
  WritingGoals,
} from '@quill/core';
import {
  currentStreak,
  exportWordLog,
  hydrateWordLog,
  recordWords,
  textStats,
  weeklyStats,
} from '@quill/core/analytics';
import { applyGoals } from '@quill/core/goals';
import { computeInsights, emptyInsights } from '@quill/extension/engine/insights';
import { check as localCheck } from './checker';

/** Minimal storage surface so tests can inject a fake without a real Chrome. */
export interface StorageLike {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

/** Injectable timers make the debounce easy to test with fake timers. */
export interface Scheduler {
  setTimeout(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}

/** The piece of `chrome.runtime` that this worker uses. */
export interface RuntimeLike {
  onMessage?: {
    addListener(
      listener: (
        message: unknown,
        sender: unknown,
        sendResponse: (response?: Message) => void,
      ) => boolean,
    ): void;
  };
  /** Broadcast to all local extension pages (popup, side panel, options). */
  sendMessage?: (message: Message) => Promise<unknown> | void;
}

/**
 * Injectable, local-only port for forwarding messages to every extension page.
 * `chrome.runtime.sendMessage` never leaves the browser; tests supply a fake.
 */
export interface RuntimeSendLike {
  sendMessage(message: Message): Promise<unknown> | void;
}

/** Shape of `chrome.storage.local` (callback style is supported by all MV3 browsers). */
export interface ChromeStorageLocalLike {
  get(keys: string | string[] | null, callback: (items: Record<string, unknown>) => void): void;
  set(items: Record<string, unknown>, callback?: () => void): void | Promise<void>;
}

/** The small subset of `chrome.tabs.query` used to locate the active tab. */
export interface TabsQueryInfo {
  active?: boolean;
  currentWindow?: boolean;
}

/** The subset of a Chrome tab that we need. */
export interface TabInfo {
  id?: number;
}

/**
 * Injectable, local-only port for forwarding messages to the active tab.
 * `chrome.tabs.sendMessage` never leaves the browser and is the only transport
 * used here; tests supply a fake with the same shape.
 */
export interface TabsLike {
  query(queryInfo: TabsQueryInfo): Promise<TabInfo[]>;
  sendMessage(
    tabId: number,
    message: Message,
    options?: { frameId: number },
  ): Promise<unknown> | void;
}

/** Shape of the global `chrome` object we rely on. */
export interface ChromeLike {
  runtime?: RuntimeLike;
  storage?: { local?: ChromeStorageLocalLike };
  tabs?: TabsLike;
}

export interface IgnoredIssue {
  ruleId: string;
  start: number;
  end: number;
  /**
   * Offending text captured from the most recent check when the issue was
   * ignored. Stable across edits, so an ignore survives offset shifts; the
   * raw offsets remain as a fallback for ignores with no captured text.
   */
  original?: string;
}

/** The subset of Chrome's message sender the worker needs (the originating tab). */
export interface MessageSenderLike {
  url?: string;
  tab?: { id?: number };
  frameId?: number;
}

export type CheckFn = (context: CheckContext) => CheckResult;

export interface BackgroundOptions {
  storage: StorageLike;
  check?: CheckFn;
  debounceMs?: number;
  scheduler?: Scheduler;
  /** Optional tabs port; falls back to `chrome.tabs` when present. */
  tabs?: TabsLike;
  /** Optional runtime port for broadcasting to extension pages. */
  runtimeSend?: RuntimeSendLike;
}

export interface BackgroundController {
  /** `sender` is the local chrome.runtime sender; used to target APPLY_REPLACEMENT. */
  handle(message: Message, sender?: MessageSenderLike): Promise<Message | undefined>;
  getSettings(): Promise<Settings>;
  getIgnoredIssues(): readonly IgnoredIssue[];
  dispose(): void;
}

interface PendingCheck {
  requestId: string;
  tab: TabScope;
  text: string;
  resolve: (response: Message) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * What the worker remembers about one tab. Ignoring an issue, and working out
 * which text an IGNORE_ISSUE meant, must never reach into another tab.
 */
interface TabScope {
  ignored: IgnoredIssue[];
  /** Issues from the tab's latest check, used to capture IGNORE_ISSUE's text. */
  lastCheckIssues: readonly Issue[];
  /** Analytics dedupe: the latest version of each text counted, newest first. */
  counted: { text: string; words: number }[];
  /**
   * Independent checks are keyed by requestId so a side-panel check can never
   * cancel the content script's check (and answer it with a spurious empty
   * result). Per tab, because side panels in two windows count from the same
   * number. Each request owns its own debounce timer and resolution.
   */
  pending: Map<string, PendingCheck>;
}

/** Texts per tab whose word counts are remembered, for pages with several fields. */
const MAX_COUNTED_TEXTS = 10;

/** True when at least half of the shorter text survives at the start and end of the other. */
export function isSameDocument(a: string, b: string): boolean {
  const shorter = Math.min(a.length, b.length);
  if (shorter === 0) return false;
  let start = 0;
  while (start < shorter && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < shorter - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return (start + end) * 2 >= shorter;
}

/** Scope for senders without a tab before any editor has been seen. */
const NO_TAB = -1;

const defaultScheduler: Scheduler = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

/** Access the global `chrome` without assuming it exists (unit tests / SSR). */
export function getChromeLike(): ChromeLike | undefined {
  return (globalThis as unknown as { chrome?: ChromeLike }).chrome;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPromiseLike(value: unknown): value is PromiseLike<void> {
  return typeof (value as { then?: unknown } | undefined)?.then === 'function';
}

/**
 * Adapt Chrome's callback storage API to a promise-based `StorageLike`.
 * A promise returned by newer browsers is also honoured.
 */
export function createChromeStorage(local: ChromeStorageLocalLike): StorageLike {
  return {
    get(keys) {
      return new Promise((resolve) => {
        local.get(keys, (items) => resolve(items ?? {}));
      });
    },
    set(items) {
      return new Promise<void>((resolve) => {
        const result = local.set(items, () => resolve());
        if (isPromiseLike(result)) void result.then(resolve);
      });
    },
  };
}

/** In-memory storage used by tests and as a safe fallback outside Chrome. */
export function createMemoryStorage(initial: Record<string, unknown> = {}): StorageLike {
  const data: Record<string, unknown> = { ...initial };
  return {
    async get(keys) {
      if (keys === null) return { ...data };
      const wanted = typeof keys === 'string' ? [keys] : keys;
      const result: Record<string, unknown> = {};
      for (const key of wanted) {
        if (key in data) result[key] = data[key];
      }
      return result;
    },
    async set(items) {
      Object.assign(data, items);
    },
  };
}

function storageFromGlobal(): StorageLike {
  const local = getChromeLike()?.storage?.local;
  return local ? createChromeStorage(local) : createMemoryStorage();
}

function tabsFromGlobal(): TabsLike | undefined {
  return getChromeLike()?.tabs;
}

/** Storage key holding the serialised daily word log. */
export const WORD_LOG_KEY = 'wordLog';

/** Runtime broadcaster backed by the global `chrome.runtime`, when available. */
function runtimeSendFromGlobal(): RuntimeSendLike | undefined {
  const runtime = getChromeLike()?.runtime;
  if (!runtime || typeof runtime.sendMessage !== 'function') return undefined;
  return { sendMessage: (message) => runtime.sendMessage?.(message) };
}

/** Validate persisted word-log data before handing it to the analytics core. */
export function parseWordLog(raw: unknown): DailyWords[] {
  if (!Array.isArray(raw)) return [];
  const entries: DailyWords[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const date = item['date'];
    const words = item['words'];
    if (typeof date !== 'string' || date === '') continue;
    if (typeof words !== 'number' || !Number.isFinite(words) || words <= 0) continue;
    entries.push({ date, words });
  }
  return entries;
}

/** Build a finite, serialisable analytics summary from the in-memory word log. */
export function currentAnalytics(): AnalyticsSummary {
  const weekly = weeklyStats();
  const today = weekly[weekly.length - 1];
  return {
    weekly,
    streak: currentStreak(),
    todayWords: today?.words ?? 0,
  };
}

/** Allowed values for each string-valued goal field (mirrors `WritingGoals`). */
const GOAL_VALUES = {
  formality: ['casual', 'neutral', 'formal'],
  audience: ['general', 'business', 'academic', 'technical'],
  domain: ['general', 'academic', 'business', 'creative', 'technical'],
  intent: ['inform', 'persuade', 'tellStory', 'describe', 'convince'],
  tone: ['general', 'knowledgeable', 'confident', 'friendly'],
} as const satisfies {
  [K in 'formality' | 'audience' | 'domain' | 'intent' | 'tone']: readonly WritingGoals[K][];
};

/** Pick a valid goal value or fall back, without widening to `any`. */
function pickGoal<K extends keyof WritingGoals>(
  raw: Record<string, unknown>,
  key: K,
  allowed: readonly WritingGoals[K][],
  fallback: WritingGoals[K],
): WritingGoals[K] {
  const value = raw[key];
  return allowed.includes(value as WritingGoals[K]) ? (value as WritingGoals[K]) : fallback;
}

/**
 * Merge goal values over a base, ignoring unknown or malformed values.
 * On load the base is `DEFAULT_GOALS`; when patching it is the current goals,
 * so an invalid patch field preserves the user's existing setting.
 */
export function mergeGoals(raw: unknown, base: WritingGoals = { ...DEFAULT_GOALS }): WritingGoals {
  if (!isRecord(raw)) return { ...base };

  const dailyWordGoal = raw['dailyWordGoal'];
  return {
    formality: pickGoal(raw, 'formality', GOAL_VALUES.formality, base.formality),
    audience: pickGoal(raw, 'audience', GOAL_VALUES.audience, base.audience),
    domain: pickGoal(raw, 'domain', GOAL_VALUES.domain, base.domain),
    intent: pickGoal(raw, 'intent', GOAL_VALUES.intent, base.intent),
    tone: pickGoal(raw, 'tone', GOAL_VALUES.tone, base.tone),
    dailyWordGoal:
      typeof dailyWordGoal === 'number' && Number.isFinite(dailyWordGoal) && dailyWordGoal >= 0
        ? Math.floor(dailyWordGoal)
        : base.dailyWordGoal,
  };
}

/**
 * Rules that cover a whole word list. "Ignore everywhere" on one of their issues
 * means that word, which goes to the dictionary; switching the rule off would
 * stop all spell checking. Older versions did, so it is also dropped when read.
 */
const WORD_RULES: ReadonlySet<string> = new Set(['spelling']);

/** Merge persisted data over defaults, ignoring unknown or malformed keys. */
export function mergeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS, personalDictionary: [] };

  const result: Settings = { ...DEFAULT_SETTINGS, personalDictionary: [] };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const value = raw[key];
    if (value === undefined) continue;

    if (key === 'locale') {
      if (value === 'en-GB' || value === 'en-US') result.locale = value;
    } else if (key === 'personalDictionary') {
      if (Array.isArray(value)) {
        result.personalDictionary = value.filter(
          (word): word is string => typeof word === 'string',
        );
      }
    } else if (key === 'goals') {
      result.goals = mergeGoals(value);
    } else if (key === 'ignoredRules') {
      if (Array.isArray(value)) {
        result.ignoredRules = value.filter(
          (rule): rule is string => typeof rule === 'string' && !WORD_RULES.has(rule),
        );
      }
    } else if (typeof value === 'boolean') {
      switch (key) {
        case 'enabled':
          result.enabled = value;
          break;
        case 'showUnderlines':
          result.showUnderlines = value;
          break;
        case 'checkGrammar':
          result.checkGrammar = value;
          break;
        case 'checkSpelling':
          result.checkSpelling = value;
          break;
        case 'checkStyle':
          result.checkStyle = value;
          break;
        default:
          break;
      }
    }
  }
  return result;
}

function createDictionary(words: string[]): PersonalDictionary {
  const set = new Set(words);
  return {
    has: (word) => set.has(word),
    add: (word) => {
      set.add(word);
    },
    remove: (word) => {
      set.delete(word);
    },
    words: () => [...set],
  };
}

function buildContext(settings: Settings, text: string): CheckContext {
  return {
    text,
    locale: settings.locale,
    personalDictionary: createDictionary(settings.personalDictionary),
    options: {
      checkGrammar: settings.checkGrammar,
      checkSpelling: settings.checkSpelling,
      checkStyle: settings.checkStyle,
      showUnderlines: settings.showUnderlines,
    },
  };
}

function isIgnored(issue: Issue, ignored: readonly IgnoredIssue[]): boolean {
  return ignored.some((entry) => {
    if (entry.ruleId !== issue.ruleId) return false;
    // Prefer the stable text identity so a later edit that shifts offsets does
    // not resurrect an issue the user already dismissed. Fall back to raw
    // offsets only for ignores captured before a check result was available.
    if (entry.original !== undefined) return entry.original === issue.original;
    return entry.start === issue.start && entry.end === issue.end;
  });
}

/** Create the message router. All dependencies are injectable for testing. */
export function createBackground(options: BackgroundOptions): BackgroundController {
  const checkFn: CheckFn = options.check ?? localCheck;
  const delay = options.debounceMs ?? 120;
  const scheduler = options.scheduler ?? defaultScheduler;
  const scopes = new Map<number, TabScope>();

  let settingsCache: Settings | undefined;

  // Keep edits from extension pages tied to the document mirrored in the panel.
  let lastEditorTabId: number | undefined;
  /** The frame last written in, per tab. */
  const editorFrames = new Map<number, number>();

  /**
   * The tab a message is about: the sender's own, or for extension pages (which
   * may have no tab, or one without a content script) the mirrored editor's.
   */
  function resolveTabKey(sender?: MessageSenderLike): number {
    if (sender?.url?.startsWith('chrome-extension://')) return lastEditorTabId ?? NO_TAB;
    return sender?.tab?.id ?? lastEditorTabId ?? NO_TAB;
  }

  function scopeFor(sender?: MessageSenderLike): TabScope {
    const key = resolveTabKey(sender);
    let scope = scopes.get(key);
    if (!scope) {
      scope = { ignored: [], lastCheckIssues: [], counted: [], pending: new Map() };
      scopes.set(key, scope);
    }
    return scope;
  }

  async function getSettings(): Promise<Settings> {
    if (settingsCache) return settingsCache;
    const stored = await options.storage.get('settings');
    settingsCache = mergeSettings(stored['settings']);
    return settingsCache;
  }

  async function persistSettings(next: Settings): Promise<void> {
    settingsCache = next;
    await options.storage.set({ settings: next });
  }

  /**
   * Rehydrate the word log from storage once, before its first use. Keeping
   * this lazy preserves the "no storage access" guarantee of AI_STATUS and the
   * settings-only message paths while still restoring the log on startup.
   */
  let hydration: Promise<void> | undefined;
  function ensureHydrated(): Promise<void> {
    if (!hydration) {
      hydration = options.storage.get(WORD_LOG_KEY).then(
        (stored) => hydrateWordLog(parseWordLog(stored[WORD_LOG_KEY])),
        () => hydrateWordLog([]),
      );
    }
    return hydration;
  }

  async function persistWordLog(): Promise<void> {
    try {
      await options.storage.set({ [WORD_LOG_KEY]: exportWordLog() });
    } catch {
      // Persistence is best effort; analytics must never break a check.
    }
  }

  /**
   * Count only newly typed words, de-duplicating CHECK/INSIGHTS calls for the
   * same text. Dedupe state stays in memory; the persisted word log keeps only
   * the accumulated totals. A text that is mostly the same as one counted before
   * is a new version of it and adds only the words it gained; deleting or fixing
   * words adds nothing. Anything else is a new document and counts in full.
   */
  async function recordFromText(text: string, tab: TabScope): Promise<void> {
    const value = typeof text === 'string' ? text : '';
    if (!value.trim() || value === tab.counted[0]?.text) return;

    const words = textStats(value).words;
    const earlier = tab.counted.find((version) => isSameDocument(version.text, value));
    const delta = words - (earlier?.words ?? 0);

    tab.counted = [{ text: value, words }, ...tab.counted.filter((v) => v !== earlier)].slice(
      0,
      MAX_COUNTED_TEXTS,
    );
    if (delta <= 0) return;

    try {
      await ensureHydrated();
      recordWords(delta);
      await persistWordLog();
    } catch {
      // Analytics are non-critical: never let them fail a check or insights.
    }
  }

  function runCheck(text: string, settings: Settings, tab: TabScope): Issue[] {
    if (!settings.enabled) return [];
    try {
      const result = checkFn(buildContext(settings, text));
      const issues = Array.isArray(result?.issues) ? result.issues : [];
      // Remember the unfiltered result so IGNORE_ISSUE can resolve the
      // offending text even for an issue that was already filtered out.
      tab.lastCheckIssues = issues;
      const suppressedRules = settings.ignoredRules ?? [];
      const visible = issues.filter(
        (issue) => !suppressedRules.includes(issue.ruleId) && !isIgnored(issue, tab.ignored),
      );
      // Goals tune presentation categories (style, readability, punctuation)
      // but never weaken correctness. This is the single point where the
      // selected audience/formality actually changes the suggestions shown.
      return applyGoals(visible, settings.goals ?? DEFAULT_GOALS);
    } catch {
      // Checkers must not break the worker; an unusual input yields no issues.
      tab.lastCheckIssues = [];
      return [];
    }
  }

  /** An extension page opened in a tab cannot host the content script; use the editor it mirrors. */
  const editorTabFor = (sender?: MessageSenderLike): number | undefined =>
    sender?.url?.startsWith('chrome-extension://') ? lastEditorTabId : sender?.tab?.id;

  /**
   * Forward a message to a specific tab's content script over local chrome.tabs.
   * Falls back to the active tab only when the sender did not supply a tab id.
   */
  async function forwardToActiveTab(message: Message, tabId?: number): Promise<void> {
    const tabs = options.tabs ?? tabsFromGlobal();
    if (!tabs) return;
    try {
      let target = tabId;
      if (typeof target !== 'number') {
        const matches = await tabs.query({ active: true, currentWindow: true });
        target = matches[0]?.id;
      }
      if (typeof target !== 'number') return;
      // Only the frame being written in: another may hold the same words.
      const frameId = editorFrames.get(target);
      if (frameId === undefined) await tabs.sendMessage(target, message);
      else await tabs.sendMessage(target, message, { frameId });
    } catch {
      // Best effort: the panel already applied the edit locally, and a missing
      // receiver (no tab / no content script) must never break the worker.
    }
  }

  /** Broadcast a local message to all extension pages via chrome.runtime. */
  async function forwardToExtensionPages(message: Message): Promise<void> {
    const sender = options.runtimeSend ?? runtimeSendFromGlobal();
    if (!sender) return;
    try {
      await sender.sendMessage(message);
    } catch {
      // Best effort: a missing receiver must never break the worker.
    }
  }

  /** Compute a finite insights payload; never throws on unusual input. */
  async function runInsights(
    message: Extract<Message, { type: 'INSIGHTS_REQUEST' }>,
    tab: TabScope,
  ): Promise<Message> {
    const requestId = message.requestId;
    try {
      const settings = await getSettings();
      const goals = settings.goals ?? DEFAULT_GOALS;
      const text = typeof message.text === 'string' ? message.text : '';
      const issues = runCheck(text, settings, tab);
      await recordFromText(text, tab);
      const base: InsightsPayload = computeInsights({ text, issues, goals });
      // Attach the persisted analytics summary from the rehydrated word log.
      const insights: InsightsPayload = { ...base, analytics: currentAnalytics() };
      return { type: 'INSIGHTS_RESULT', requestId, insights };
    } catch {
      return { type: 'INSIGHTS_RESULT', requestId, insights: emptyInsights() };
    }
  }

  function emptyResult(requestId: string): Message {
    return { type: 'CHECK_RESULT', requestId, issues: [] };
  }

  /** Run one request's debounced check; never touches another request's slot. */
  function flush(requestId: string, tab: TabScope): void {
    const current = tab.pending.get(requestId);
    if (!current) return;
    tab.pending.delete(requestId);

    void (async () => {
      const settings = await getSettings();
      const issues = runCheck(current.text, settings, current.tab);
      await recordFromText(current.text, current.tab);
      current.resolve({
        type: 'CHECK_RESULT',
        requestId: current.requestId,
        issues,
        ...(settings.showUnderlines ? {} : { showUnderlines: false as const }),
      });
    })().catch(() => current.resolve(emptyResult(current.requestId)));
  }

  function scheduleCheck(
    message: Extract<Message, { type: 'CHECK_REQUEST' }>,
    tab: TabScope,
  ): Promise<Message> {
    return new Promise<Message>((resolve) => {
      const requestId = message.requestId;
      // Re-issuing the SAME requestId is a newest-text-wins update: settle the
      // old promise with an empty result and replace its timer. A DIFFERENT
      // requestId is an independent caller and is left completely untouched.
      const existing = tab.pending.get(requestId);
      if (existing) {
        scheduler.clearTimeout(existing.timer);
        existing.resolve(emptyResult(requestId));
      }

      const timer = scheduler.setTimeout(() => flush(requestId, tab), delay);
      tab.pending.set(requestId, { requestId, tab, text: message.text, resolve, timer });
    });
  }

  async function handle(
    message: Message,
    sender?: MessageSenderLike,
  ): Promise<Message | undefined> {
    switch (message.type) {
      case 'CHECK_REQUEST':
        return scheduleCheck(message, scopeFor(sender));

      case 'GET_SETTINGS':
        return { type: 'SETTINGS_RESULT', settings: await getSettings() };

      case 'SET_SETTINGS': {
        const current = await getSettings();
        const patch = message.patch;
        const next: Settings = { ...current, ...patch };
        if (Array.isArray(patch.personalDictionary)) {
          next.personalDictionary = [...patch.personalDictionary];
        }
        await persistSettings(next);
        return { type: 'SETTINGS_RESULT', settings: next };
      }

      case 'GET_GOALS':
        return { type: 'SETTINGS_RESULT', settings: await getSettings() };

      case 'SET_GOALS': {
        const current = await getSettings();
        // Merge the patch over the CURRENT goals: invalid patch values fall
        // back to the existing setting, never silently to DEFAULT_GOALS.
        const goals = mergeGoals(message.patch, current.goals ?? DEFAULT_GOALS);
        const next: Settings = { ...current, goals };
        await persistSettings(next);
        return { type: 'SETTINGS_RESULT', settings: next };
      }

      case 'INSIGHTS_REQUEST':
        return runInsights(message, scopeFor(sender));

      case 'EDITOR_TEXT':
        if (typeof sender?.tab?.id === 'number' && !sender.url?.startsWith('chrome-extension://')) {
          lastEditorTabId = sender.tab.id;
          if (typeof sender.frameId === 'number') editorFrames.set(sender.tab.id, sender.frameId);
        }
        // Mirror the active editor locally so the side panel can auto-check it.
        await forwardToExtensionPages(message);
        return undefined;

      case 'GET_EDITOR_TEXT':
        // The tab the panel just switched to; failing that the page in front,
        // unless the panel itself is a tab in front.
        await forwardToActiveTab(
          message,
          typeof message.tabId === 'number'
            ? message.tabId
            : sender?.tab
              ? lastEditorTabId
              : undefined,
        );
        return undefined;

      case 'GET_ANALYTICS': {
        await ensureHydrated();
        return { type: 'ANALYTICS_RESULT', analytics: currentAnalytics() };
      }

      case 'APPLY_REPLACEMENT':
      case 'UNDO_REPLACEMENT':
      case 'REPLACE_DOCUMENT':
        await forwardToActiveTab(message, editorTabFor(sender));
        return undefined;

      case 'IGNORE_RULE': {
        // Rule-wide suppression is persisted with the other settings so it
        // survives a worker restart, unlike the offset-based in-memory ignores.
        const ruleId = typeof message.ruleId === 'string' ? message.ruleId.trim() : '';
        if (ruleId && !WORD_RULES.has(ruleId)) {
          const current = await getSettings();
          const suppressed = current.ignoredRules ?? [];
          if (!suppressed.includes(ruleId)) {
            await persistSettings({ ...current, ignoredRules: [...suppressed, ruleId] });
          }
        }
        return undefined;
      }

      case 'ADD_WORD': {
        const word = typeof message.word === 'string' ? message.word.trim() : '';
        const current = await getSettings();
        if (word && !current.personalDictionary.includes(word)) {
          await persistSettings({
            ...current,
            personalDictionary: [...current.personalDictionary, word],
          });
        }
        return { type: 'SETTINGS_RESULT', settings: await getSettings() };
      }

      case 'IGNORE_ISSUE': {
        // The contract message carries only ruleId + offsets. Resolve the
        // offending text from the latest check so the ignore stays stable when
        // later edits shift the offsets of the same logical issue.
        const { ignored, lastCheckIssues } = scopeFor(sender);
        const sameRule = lastCheckIssues.filter((issue) => issue.ruleId === message.ruleId);
        const source =
          sameRule.find((issue) => issue.start === message.start && issue.end === message.end) ??
          (sameRule.length === 1 ? sameRule[0] : undefined);
        const original = source?.original;
        const entry: IgnoredIssue = {
          ruleId: message.ruleId,
          start: message.start,
          end: message.end,
          ...(typeof original === 'string' ? { original } : {}),
        };
        const duplicate = ignored.some((item) =>
          original !== undefined
            ? item.ruleId === entry.ruleId && item.original === original
            : item.ruleId === entry.ruleId && item.start === entry.start && item.end === entry.end,
        );
        if (!duplicate) ignored.push(entry);
        // The page still shows the issue until it checks the text again.
        await forwardToActiveTab(message, editorTabFor(sender));
        return undefined;
      }

      case 'AI_STATUS':
        // The only AI seam: no provider, no model, no network.
        return { type: 'AI_STATUS', connected: false, label: 'AI not connected' };

      default:
        return undefined;
    }
  }

  function dispose(): void {
    for (const { pending } of scopes.values()) {
      for (const entry of pending.values()) {
        scheduler.clearTimeout(entry.timer);
        entry.resolve(emptyResult(entry.requestId));
      }
      pending.clear();
    }
  }

  return {
    handle,
    getSettings,
    getIgnoredIssues: () => [...scopes.values()].flatMap((tab) => tab.ignored),
    dispose,
  };
}

/** Wire the controller to Chrome's runtime. Safe to call once per worker. */
export function startBackground(options: Partial<BackgroundOptions> = {}): BackgroundController {
  const controller = createBackground({
    storage: options.storage ?? storageFromGlobal(),
    check: options.check,
    debounceMs: options.debounceMs,
    scheduler: options.scheduler,
    tabs: options.tabs,
    runtimeSend: options.runtimeSend,
  });

  getChromeLike()?.runtime?.onMessage?.addListener((message, sender, sendResponse) => {
    if (!isMessage(message)) return false;
    void controller.handle(message, sender as MessageSenderLike | undefined).then(
      (response) => sendResponse(response),
      // A storage failure must still answer the sender and never surface as an
      // unhandled rejection (the response value is optional in the contract).
      () => sendResponse(undefined),
    );
    return true;
  });

  return controller;
}

// Register when executed as the MV3 service worker. Unit tests either set up a
// mocked `chrome` before dynamically importing this module, or use
// `createBackground` directly.
if (getChromeLike()?.runtime?.onMessage) {
  startBackground();
}
