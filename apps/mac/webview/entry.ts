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
import { addToPersonalDictionary } from './engine';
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

  const actions: WebviewActions = {
    onApply(issue, replacement) {
      const current = app;
      if (!current) return;
      const text = current.store.getState().result.text;
      if (issue.start < 0 || issue.end > text.length || issue.start > issue.end) return;

      // Apply the fix to the full text and write it back through the helper.
      const next = text.slice(0, issue.start) + replacement.value + text.slice(issue.end);
      void replaceSelection(invoke, next).then((ok) => {
        if (ok) void current.check(next);
      });
    },
    onIgnore(issue) {
      const current = app;
      if (!current) return;
      const state = current.store.getState();
      const issues = state.result.issues.filter(
        (candidate) =>
          !(
            candidate.ruleId === issue.ruleId &&
            candidate.start === issue.start &&
            candidate.end === issue.end
          ),
      );
      current.store.setState({ result: { ...state.result, issues } });
    },
    onAddToDictionary(word) {
      addToPersonalDictionary(word);
      const current = app;
      if (current) void current.refresh();
    },
  };

  app = mountWebview({ results, insights, editor }, invoke, actions);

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
