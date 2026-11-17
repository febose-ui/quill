/**
 * TS side of the macOS shell bridge.
 *
 * The Rust side registers the global accelerator declared in `tauri.conf.json`
 * and emits a local Tauri event when it fires. This module maps that event to
 * an action and invokes the Rust command that talks to the Swift selection
 * helper. Everything is injected through small ports so the logic is pure and
 * unit-testable without the Tauri runtime.
 *
 * Local only: Tauri `listen`/`invoke` are in-process IPC. No network code.
 */

/** The global accelerator declared in the config and registered in Rust. */
export const CHECK_SELECTION_SHORTCUT = 'Cmd+Shift+.';

/** Name of the local Tauri event emitted by the global-shortcut handler. */
export const SHORTCUT_EVENT = 'quill://shortcut';

/** Name of the Tauri command that runs the Swift accessibility helper. */
export const CHECK_SELECTION_COMMAND = 'check_selection';

/** Actions the shell can dispatch from a global shortcut. */
export type ShortcutAction = 'check-selection';

/** The payload emitted alongside {@link SHORTCUT_EVENT}: a raw accelerator. */
export type ShortcutPayload = string;

/** Event shape delivered by Tauri's `listen`. */
export interface ShortcutEvent {
  payload: ShortcutPayload;
}

/** Minimal `listen` port, mirroring `@tauri-apps/api/event`. */
export interface ListenPort {
  listen(event: string, handler: (event: ShortcutEvent) => void): Promise<() => void>;
}

/** Minimal `invoke` port, mirroring `@tauri-apps/api/tauri`. */
export interface InvokePort {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>;
}

/** All runtime ports the bridge needs. */
export interface BridgePorts extends ListenPort, InvokePort {}

/** Result returned by the `check_selection` Rust command. */
export interface SelectionResult {
  text: string;
  start: number;
  end: number;
}

/** A teardown function that removes the event listener. */
export type Teardown = () => void;

/** The live bridge, which can be torn down on app shutdown. */
export interface ShortcutBridge {
  start(): Promise<Teardown>;
}

/**
 * Map a raw shortcut accelerator to the action it triggers.
 * Unknown accelerators are ignored (return `null`).
 */
export function mapShortcutToAction(shortcut: string): ShortcutAction | null {
  switch (shortcut) {
    case CHECK_SELECTION_SHORTCUT:
      return 'check-selection';
    default:
      return null;
  }
}

/** Narrow an unknown `invoke` result to a {@link SelectionResult}. */
function isSelectionResult(value: unknown): value is SelectionResult {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['text'] === 'string' &&
    typeof candidate['start'] === 'number' &&
    typeof candidate['end'] === 'number'
  );
}

/**
 * Build the bridge. `onSelection` is called with the selected text whenever
 * the configured global shortcut fires and the helper returns a selection.
 */
export function createShortcutBridge(
  ports: BridgePorts,
  onSelection: (selection: SelectionResult) => void,
  onError?: (reason: unknown) => void,
): ShortcutBridge {
  return {
    async start() {
      return ports.listen(SHORTCUT_EVENT, (event) => {
        const action = mapShortcutToAction(event.payload);
        if (action === null) return;

        void ports
          .invoke(CHECK_SELECTION_COMMAND)
          .then((result) => {
            if (isSelectionResult(result)) onSelection(result);
          })
          .catch((reason: unknown) => {
            // e.g. Accessibility permission denied. Report it so the webview
            // can show a clear message instead of failing silently.
            onError?.(reason);
          });
      });
    },
  };
}
