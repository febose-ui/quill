/**
 * Mounts both Mac panels into the hidden Tauri window.
 *
 * The results panel (`apps/mac/ui/src`) and the insights panel
 * (`apps/mac/insights/src`) are pure Preact views. This module is their host: it
 * owns the local store, renders both views from a single snapshot, and converts
 * panel actions into calls supplied by the shell. Checking and insight
 * computation happen entirely in TypeScript in `engine.ts` — the only IPC to
 * Rust is reading the current system selection. No model, no network and no
 * remote assets are involved.
 */
import { h, render } from 'preact';
import type { Issue, Replacement } from '@quill/core';
import { ResultsPanel } from '../ui/src/index';
import { InsightsPanel } from '../insights/src/index';
import { localCheck, type CheckPayload } from './engine';
import { getSelection, type Invoke } from './ipc';
import { createStore, emptyState, type WebviewState, type WebviewStore } from './store';

/** DOM elements the shell provides for the two panels (and optional editor). */
export interface WebviewRoots {
  results: HTMLElement;
  insights: HTMLElement;
  /** When supplied, its `input` events are checked automatically and locally. */
  editor?: HTMLTextAreaElement | null;
}

/** Actions the shell can attach to panel buttons. */
export interface WebviewActions {
  onApply?: (issue: Issue, replacement: Replacement) => void;
  onIgnore?: (issue: Issue) => void;
  onAddToDictionary?: (word: string) => void;
}

/** Handle returned by {@link mountWebview}. */
export interface MountedWebview {
  store: WebviewStore;
  /** Run one local TS check and update both panels from the returned payload. */
  check(text: string): Promise<CheckPayload>;
  /** Read the system selection over local IPC, then check its text locally. */
  checkSelection(): Promise<CheckPayload | null>;
  /** Re-run the check for the text in the last result. */
  refresh(): Promise<CheckPayload>;
  /** Unmount both panels and detach all listeners. Idempotent. */
  dispose(): void;
}

/** Render both panels from one state snapshot. Exported for direct DOM tests. */
export function renderPanels(
  state: WebviewState,
  roots: WebviewRoots,
  actions: WebviewActions = {},
): void {
  render(
    h(ResultsPanel, {
      issues: state.result.issues,
      onApply: (issue, replacement) => actions.onApply?.(issue, replacement),
      onIgnore: (issue) => actions.onIgnore?.(issue),
      onAddToDictionary: (word) => actions.onAddToDictionary?.(word),
    }),
    roots.results,
  );

  render(
    h(InsightsPanel, {
      insights: state.insights,
      issues: state.result.issues,
      onApply: (issue, replacement) => actions.onApply?.(issue, replacement),
      onIgnore: (issue) => actions.onIgnore?.(issue),
    }),
    roots.insights,
  );
}

/**
 * Create the webview application. Both panels are mounted immediately with the
 * empty state; every successful `check()` publishes a new snapshot to the store
 * and the subscription re-renders them. The optional `invoke` bridge is used
 * ONLY to read the system selection — never to send text to Rust for checking.
 */
export function mountWebview(
  roots: WebviewRoots,
  invoke?: Invoke,
  actions: WebviewActions = {},
): MountedWebview {
  const store = createStore(emptyState());
  let disposed = false;

  const unsubscribe = store.subscribe((state) => renderPanels(state, roots, actions));
  renderPanels(store.getState(), roots, actions);

  const check = async (text: string): Promise<CheckPayload> => {
    const payload = localCheck(text);
    if (!disposed) {
      store.setState({ result: payload.result, insights: payload.insights });
    }
    return payload;
  };

  const checkSelection = async (): Promise<CheckPayload | null> => {
    if (!invoke) {
      return null;
    }
    try {
      const selection = await getSelection(invoke);
      if (!selection?.text) {
        return null;
      }
      if (roots.editor) {
        roots.editor.value = selection.text;
      }
      return await check(selection.text);
    } catch {
      // Selection access can be denied (Accessibility permission); keep the
      // last good snapshot and never throw into the UI.
      return null;
    }
  };

  const refresh = (): Promise<CheckPayload> => check(store.getState().result.text);

  let onEditorInput: (() => void) | null = null;
  if (roots.editor) {
    const editor = roots.editor;
    onEditorInput = () => {
      // Checking is local and deterministic, so it cannot fail on IPC; still
      // guard the UI against an unexpected exception from a core module.
      void check(editor.value).catch(() => undefined);
    };
    editor.addEventListener('input', onEditorInput);
  }

  return {
    store,
    check,
    checkSelection,
    refresh,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      unsubscribe();
      if (roots.editor && onEditorInput) {
        roots.editor.removeEventListener('input', onEditorInput);
      }
      render(null, roots.results);
      render(null, roots.insights);
    },
  };
}
