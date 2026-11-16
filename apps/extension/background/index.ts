/**
 * Quill MV3 background service worker.
 *
 * All traffic is local `chrome.runtime` messaging; there is no HTTP, no
 * telemetry and no model code here. The module exports a testable controller
 * (`createBackground`) plus a small Chrome adapter, and self-registers when it
 * is loaded as the real service worker.
 *
 * Messages handled (see apps/extension/shared/messages.ts for the contract):
 *   CHECK_REQUEST    -> CHECK_RESULT    (debounced, newest request wins)
 *   GET_SETTINGS     -> SETTINGS_RESULT
 *   SET_SETTINGS     -> SETTINGS_RESULT (patch applied and persisted)
 *   GET_GOALS        -> SETTINGS_RESULT (settings.goals ?? DEFAULT_GOALS)
 *   SET_GOALS        -> SETTINGS_RESULT (goals patch applied and persisted)
 *   INSIGHTS_REQUEST -> INSIGHTS_RESULT (real offline engine + core modules,
 *                      with a finite persisted analytics summary attached)
 *   APPLY_REPLACEMENT -> forwarded to the active tab (no reply body)
 *   ADD_WORD         -> SETTINGS_RESULT (persisted to personalDictionary)
 *   IGNORE_ISSUE     -> no reply body   (ruleId + range remembered in memory)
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
  sendMessage(tabId: number, message: Message): Promise<unknown> | void;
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
  handle(message: Message): Promise<Message | undefined>;
  getSettings(): Promise<Settings>;
  getIgnoredIssues(): readonly IgnoredIssue[];
  dispose(): void;
}

interface PendingCheck {
  requestId: string;
  text: string;
  resolve: (response: Message) => void;
}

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

/** Merge persisted goals over defaults, ignoring unknown or malformed values. */
export function mergeGoals(raw: unknown): WritingGoals {
  const base: WritingGoals = { ...DEFAULT_GOALS };
  if (!isRecord(raw)) return base;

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
  return ignored.some(
    (entry) =>
      entry.ruleId === issue.ruleId && entry.start === issue.start && entry.end === issue.end,
  );
}

/** Create the message router. All dependencies are injectable for testing. */
export function createBackground(options: BackgroundOptions): BackgroundController {
  const checkFn: CheckFn = options.check ?? localCheck;
  const delay = options.debounceMs ?? 120;
  const scheduler = options.scheduler ?? defaultScheduler;
  const ignored: IgnoredIssue[] = [];

  let settingsCache: Settings | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: PendingCheck | undefined;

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

  /** Count the words of a real check, then persist the updated word log. */
  async function recordFromText(text: string): Promise<void> {
    try {
      await ensureHydrated();
      recordWords(textStats(typeof text === 'string' ? text : '').words);
      await persistWordLog();
    } catch {
      // Analytics are non-critical: never let them fail a check or insights.
    }
  }

  function runCheck(text: string, settings: Settings): Issue[] {
    if (!settings.enabled) return [];
    try {
      const result = checkFn(buildContext(settings, text));
      const issues = Array.isArray(result?.issues) ? result.issues : [];
      return issues.filter((issue) => !isIgnored(issue, ignored));
    } catch {
      // Checkers must not break the worker; an unusual input yields no issues.
      return [];
    }
  }

  /** Forward a message to the active tab's content script over local chrome.tabs. */
  async function forwardToActiveTab(message: Message): Promise<void> {
    const tabs = options.tabs ?? tabsFromGlobal();
    if (!tabs) return;
    try {
      const matches = await tabs.query({ active: true, currentWindow: true });
      const tabId = matches[0]?.id;
      if (typeof tabId !== 'number') return;
      await tabs.sendMessage(tabId, message);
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
  ): Promise<Message> {
    const requestId = message.requestId;
    try {
      const settings = await getSettings();
      const goals = settings.goals ?? DEFAULT_GOALS;
      const text = typeof message.text === 'string' ? message.text : '';
      const issues = runCheck(text, settings);
      await recordFromText(text);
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

  function flush(): void {
    timer = undefined;
    const current = pending;
    pending = undefined;
    if (!current) return;

    void (async () => {
      const settings = await getSettings();
      const issues = runCheck(current.text, settings);
      await recordFromText(current.text);
      current.resolve({
        type: 'CHECK_RESULT',
        requestId: current.requestId,
        issues,
      });
    })().catch(() => current.resolve(emptyResult(current.requestId)));
  }

  function scheduleCheck(message: Extract<Message, { type: 'CHECK_REQUEST' }>): Promise<Message> {
    return new Promise<Message>((resolve) => {
      // A superseded request gets an empty (stale) result so no sender hangs.
      if (pending) pending.resolve(emptyResult(pending.requestId));
      if (timer !== undefined) scheduler.clearTimeout(timer);

      pending = { requestId: message.requestId, text: message.text, resolve };
      timer = scheduler.setTimeout(flush, delay);
    });
  }

  async function handle(message: Message): Promise<Message | undefined> {
    switch (message.type) {
      case 'CHECK_REQUEST':
        return scheduleCheck(message);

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
        const goals = mergeGoals({ ...(current.goals ?? DEFAULT_GOALS), ...message.patch });
        const next: Settings = { ...current, goals };
        await persistSettings(next);
        return { type: 'SETTINGS_RESULT', settings: next };
      }

      case 'INSIGHTS_REQUEST':
        return runInsights(message);

      case 'EDITOR_TEXT':
        // Mirror the active editor locally so the side panel can auto-check it.
        await forwardToExtensionPages(message);
        return undefined;

      case 'GET_ANALYTICS': {
        await ensureHydrated();
        return { type: 'ANALYTICS_RESULT', analytics: currentAnalytics() };
      }

      case 'APPLY_REPLACEMENT':
        await forwardToActiveTab(message);
        return undefined;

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
        const entry: IgnoredIssue = {
          ruleId: message.ruleId,
          start: message.start,
          end: message.end,
        };
        if (
          !ignored.some(
            (item) =>
              item.ruleId === entry.ruleId && item.start === entry.start && item.end === entry.end,
          )
        ) {
          ignored.push(entry);
        }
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
    if (timer !== undefined) {
      scheduler.clearTimeout(timer);
      timer = undefined;
    }
    if (pending) {
      pending.resolve(emptyResult(pending.requestId));
      pending = undefined;
    }
  }

  return {
    handle,
    getSettings,
    getIgnoredIssues: () => ignored,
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

  getChromeLike()?.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
    if (!isMessage(message)) return false;
    void controller.handle(message).then((response) => sendResponse(response));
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
