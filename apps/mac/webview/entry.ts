/**
 * Browser entry for the hidden Tauri window. Loaded by `index.html`; it finds
 * the host elements, resolves the real local Tauri bridge and starts the app.
 * Keeping auto-start here (separate from `app.ts`) lets tests import the app
 * without any side effects.
 *
 * This is the production wiring that makes the global shortcut live: the
 * `quill://shortcut` event is consumed by the shell's shortcut bridge, which
 * reads the system selection over local IPC and hands it to `checkSelection()`.
 * All checking still happens in TypeScript in `engine.ts`; Rust never receives
 * text for analysis and there is no network/AI code.
 */
import {
  mountWebview,
  selectionErrorMessage,
  type MountedWebview,
  type WebviewActions,
} from './app';
import {
  addToPersonalDictionary,
  ignoreIssue,
  personalWords,
  removeFromPersonalDictionary,
} from './engine';
import {
  createTauriInvoke,
  createTauriListen,
  replaceSelection,
  type Invoke,
  type Listen,
} from './ipc';
import { createShortcutBridge, type BridgePorts } from '../shell/bridge/shortcut';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** Replace part of the box the way typing would, so Cmd+Z takes it back. */
function editBox(editor: HTMLTextAreaElement, start: number, end: number, value: string): void {
  editor.focus();
  editor.setSelectionRange(start, end);
  const done =
    value === ''
      ? document.execCommand?.('delete')
      : document.execCommand?.('insertText', false, value);
  if (done) return;
  editor.setRangeText(value, start, end, 'end');
  editor.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Run an action that may remove the button that was pressed, then move keyboard
 * focus to the suggestion that took its place, or to the box when none is left.
 */
function keepFocus(panel: HTMLElement, editor: HTMLElement | null, action: () => void): void {
  const selector = '.issue, .insight-issue';
  const row = document.activeElement?.closest(selector);
  const index = row ? [...panel.querySelectorAll(selector)].indexOf(row) : -1;
  action();
  if (index < 0 || document.activeElement?.closest(selector)) return;
  const rows = panel.querySelectorAll(selector);
  const next = rows[Math.min(index, rows.length - 1)]?.querySelector<HTMLElement>('button');
  (next ?? editor)?.focus();
}

/** Injectable bridges, so happy-dom tests can drive a fake Tauri event bus. */
export interface BootstrapOptions {
  invoke?: Invoke;
  listen?: Listen;
}

/** Live handle returned by {@link bootstrap}. */
export interface BootstrapHandle {
  app: MountedWebview;
  /** Detach the shortcut listener, the app listeners and both panels. */
  dispose(): void;
}

/**
 * Mount both panels, attach real panel actions and start listening for the
 * global shortcut. Returns `null` when the host elements are absent (e.g. a
 * preview page that did not load our `index.html`).
 */
export async function bootstrap(options: BootstrapOptions = {}): Promise<BootstrapHandle | null> {
  const results = byId('quill-results');
  const insights = byId('quill-insights');
  if (!results || !insights) {
    return null;
  }
  const editor = byId<HTMLTextAreaElement>('quill-editor');

  const invoke = options.invoke ?? createTauriInvoke();
  const listen = options.listen ?? createTauriListen();

  // `app` is assigned right after the actions object is built; every action
  // reads it lazily at click time.
  let app: MountedWebview | null = null;
  let applying = false;

  const keepPanelFocus = (action: () => void): void =>
    keepFocus(insights.contains(document.activeElement) ? insights : results, editor, action);

  const recheck = (): void => {
    const current = app;
    if (!current) return;
    keepPanelFocus(() => {
      current.store.setState({ dictionary: personalWords() });
      void current.refresh();
    });
  };

  const actions: WebviewActions = {
    onApply(issue, replacement) {
      const current = app;
      if (!current || applying) return;
      const { result, source } = current.store.getState();
      const text = result.text;
      if (issue.start < 0 || issue.end > text.length || issue.start > issue.end) return;

      if (source === 'box' && editor) {
        editBox(editor, issue.start, issue.end, replacement.value);
        return;
      }

      // Apply the fix to the full text and write it back through the helper.
      const next = text.slice(0, issue.start) + replacement.value + text.slice(issue.end);
      applying = true;
      replaceSelection(invoke, next, source === 'selection' ? text : undefined)
        .then((ok) => {
          if (!ok) throw new Error('The other app did not accept the change.');
          // A new selection may have been read while the write was under way.
          if (current.store.getState().result.text !== text) return;
          if (editor) editor.value = next;
          current.store.setState({ error: null });
          keepPanelFocus(() => void current.check(next));
        })
        .catch((reason: unknown) => {
          current.store.setState({ error: selectionErrorMessage(reason) });
        })
        .finally(() => {
          applying = false;
        });
    },
    onIgnore(issue) {
      ignoreIssue(issue);
      recheck();
    },
    onAddToDictionary(word) {
      addToPersonalDictionary(word);
      recheck();
    },
    onRemoveFromDictionary(word) {
      removeFromPersonalDictionary(word);
      recheck();
      if (document.activeElement === document.body) editor?.focus();
    },
  };

  app = mountWebview({ results, insights, editor }, invoke, actions);
  app.store.setState({ dictionary: personalWords() });

  // Adapt the generic Tauri `listen` payload to the shortcut bridge's typed
  // event. The payload emitted by Rust is the accelerator string.
  const ports: BridgePorts = {
    listen: (event, handler) =>
      listen(event, (tauriEvent) => {
        const payload = tauriEvent.payload;
        handler({ payload: typeof payload === 'string' ? payload : String(payload ?? '') });
      }),
    invoke,
  };

  const currentApp = app;
  const teardown = await createShortcutBridge(
    ports,
    (selection) => {
      void currentApp.checkSelection(selection);
    },
    (reason) => {
      currentApp.store.setState({ error: selectionErrorMessage(reason) });
    },
  ).start();

  return {
    app: currentApp,
    dispose(): void {
      teardown();
      currentApp.dispose();
    },
  };
}

/**
 * Tests set this flag before importing the module so they can call
 * `bootstrap()` with injected fakes instead of the real Tauri bridges.
 */
const noAutoStart =
  (window as unknown as { __QUILL_NO_AUTOSTART__?: boolean }).__QUILL_NO_AUTOSTART__ === true;

if (!noAutoStart) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void bootstrap(), { once: true });
  } else {
    void bootstrap();
  }
}
