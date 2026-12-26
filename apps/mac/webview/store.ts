/**
 * A tiny local store shared by the two Mac panels.
 *
 * The webview never fetches anything: the local TypeScript engine produces a
 * check payload, the store keeps the latest result/insights pair, and both
 * panels re-render from that single snapshot. This is deliberately
 * framework-free so it can be unit-tested without a DOM.
 */
import type { CheckResult, InsightsPayload } from '@quill/core';
import type { ReadabilitySummary } from '../ui/src/index';

/** Where the text on show came from, and so where a fix is written. */
export type TextSource = 'box' | 'selection';

/** The complete state both panels render from. */
export interface WebviewState {
  result: CheckResult;
  insights: InsightsPayload;
  /** A host-level status/error (e.g. missing Accessibility permission). */
  error?: string | null;
  readability?: ReadabilitySummary | null;
  source?: TextSource;
  /** Words the user added to the dictionary. */
  dictionary?: string[];
}

/** Called whenever the state changes. */
export type WebviewListener = (state: WebviewState) => void;

/** Minimal observable store contract used by the webview. */
export interface WebviewStore {
  getState(): WebviewState;
  setState(patch: Partial<WebviewState>): void;
  subscribe(listener: WebviewListener): () => void;
}

/** A finite, empty payload shown before the first local check completes. */
export function emptyState(): WebviewState {
  return {
    result: { text: '', issues: [] },
    insights: {
      scores: { clarity: 0, engagement: 0, delivery: 0, overall: 0 },
      tone: { label: 'neutral', confidence: 0, evidence: [] },
      stats: { words: 0, characters: 0, sentences: 0, paragraphs: 0, readingMinutes: 0 },
      categoryCounts: {},
      goalAdherence: 100,
      issueCount: 0,
    },
  };
}

/** Create an observable store initialised with `initial` (or an empty payload). */
export function createStore(initial: WebviewState = emptyState()): WebviewStore {
  let state = initial;
  const listeners = new Set<WebviewListener>();

  return {
    getState: () => state,
    setState(patch: Partial<WebviewState>): void {
      state = { ...state, ...patch };
      // Copy before iterating so a listener may unsubscribe itself safely.
      for (const listener of [...listeners]) {
        listener(state);
      }
    },
    subscribe(listener: WebviewListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
