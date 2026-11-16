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
import { getSelection, type Invoke, type Selection } from './ipc';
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
  /**
   * Check the system selection locally. When `selection` is supplied (e.g. it
   * was already read by the shortcut bridge) no extra IPC read is performed.
   */
  checkSelection(selection?: Selection): Promise<CheckPayload | null>;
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
  const status = state.error ? h('p', { class: 'quill-status', role: 'alert' }, state.error) : null;

  render(
    h(
      'div',
      { class: 'quill-panel-wrapper' },
      status,
      h(ResultsPanel, {
        issues: state.result.issues,
        onApply: (issue, replacement) => actions.onApply?.(issue, replacement),
        onIgnore: (issue) => actions.onIgnore?.(issue),
        onAddToDictionary: (word) => actions.onAddToDictionary?.(word),
      }),
    ),
    roots.results,
  );

  render(
    h(
      'div',
      { class: 'quill-panel-wrapper' },
      status,
      h(InsightsPanel, {
        insights: state.insights,
        issues: state.result.issues,
        onApply: (issue, replacement) => actions.onApply?.(issue, replacement),
        onIgnore: (issue) => actions.onIgnore?.(issue),
      }),
    ),
    roots.insights,
  );
}

/**
 * Turn a rejected IPC call into a human-readable message. The Rust command
 * returns a `Result<_, String>` for permission/helper failures, which reaches
 * here as an Error (v1 bridge) or a bare string (v2 bridge).
 */
export function selectionErrorMessage(reason: unknown): string {
  if (reason instanceof Error && reason.message) return reason.message;
  if (typeof reason === 'string' && reason.length > 0) return reason;
  if (reason && typeof reason === 'object' && 'message' in reason) {
    const message = (reason as { message?: unknown }).message;
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return 'Could not read the system selection.';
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

  const checkSelection = async (selection?: Selection): Promise<CheckPayload | null> => {
    if (!selection && !invoke) {
      return null;
    }
    try {
      // The shortcut bridge may have already read the selection; avoid a
      // second, redundant IPC round-trip in that case.
      const current = selection ?? (await getSelection(invoke!));
      if (!current?.text) {
        if (!disposed) {
          store.setState({ error: 'No text is selected in the active application.' });
        }
        return null;
      }
      if (roots.editor) {
        roots.editor.value = current.text;
      }
      if (!disposed) {
        store.setState({ error: null });
      }
      return await check(current.text);
    } catch (reason) {
      // Selection access can be denied (Accessibility permission). Surface a
      // clear message in both panels, keep the last good snapshot and never
      // throw into the UI.
      if (!disposed) {
        store.setState({ error: selectionErrorMessage(reason) });
      }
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
