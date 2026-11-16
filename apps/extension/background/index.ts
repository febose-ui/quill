/**
 * Quill MV3 background service worker.
 *
 * All traffic is local `chrome.runtime` messaging; there is no HTTP, no
 * telemetry and no model code here. The module exports a testable controller
 * (`createBackground`) plus a small Chrome adapter, and self-registers when it
 * is loaded as the real service worker.
 *
 * Messages handled (see apps/extension/shared/messages.ts for the contract):
 *   CHECK_REQUEST -> CHECK_RESULT   (debounced, newest request wins)
 *   GET_SETTINGS -> SETTINGS_RESULT
 *   SET_SETTINGS -> SETTINGS_RESULT (patch applied and persisted)
 *   ADD_WORD     -> SETTINGS_RESULT (persisted to personalDictionary)
 *   IGNORE_ISSUE -> no reply body   (ruleId + range remembered in memory)
 *   AI_STATUS    -> { connected: false, label: 'AI not connected' }
 */
import {
  DEFAULT_SETTINGS,
  isMessage,
  type Message,
  type Settings,
} from '@quill/extension/shared/messages';
import type { CheckContext, CheckResult, Issue, PersonalDictionary } from '@quill/core';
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
}

/** Shape of `chrome.storage.local` (callback style is supported by all MV3 browsers). */
export interface ChromeStorageLocalLike {
  get(keys: string | string[] | null, callback: (items: Record<string, unknown>) => void): void;
  set(items: Record<string, unknown>, callback?: () => void): void | Promise<void>;
}

/** Shape of the global `chrome` object we rely on. */
export interface ChromeLike {
  runtime?: RuntimeLike;
  storage?: { local?: ChromeStorageLocalLike };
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

  function emptyResult(requestId: string): Message {
    return { type: 'CHECK_RESULT', requestId, issues: [] };
  }

  function flush(): void {
    timer = undefined;
    const current = pending;
    pending = undefined;
    if (!current) return;

    void getSettings().then(
      (settings) => {
        current.resolve({
          type: 'CHECK_RESULT',
          requestId: current.requestId,
          issues: runCheck(current.text, settings),
        });
      },
      () => current.resolve(emptyResult(current.requestId)),
    );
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
