/**
 * Thin, local Tauri IPC bridge for the Mac webview.
 *
 * Rust is only allowed to read the system selection through the Swift
 * accessibility helper; all checking happens locally in TypeScript (see
 * `engine.ts`). No text is ever sent to Rust for analysis, and no network API
 * of any kind is used. A tiny `Invoke` function type keeps the webview
 * unit-testable with an injected fake invoker instead of a real Tauri runtime.
 */
/** Name of the only remaining Rust command: read the system selection. */
export const SELECTION_COMMAND = 'check_selection';

/** The system selection reported by the local Swift accessibility helper. */
export interface Selection {
  text: string;
  start: number;
  end: number;
}

/** A minimal `invoke` compatible with Tauri's local IPC. */
export type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

interface TauriIpcMessage {
  cmd: string;
  callback: (value: unknown) => void;
  error: (reason: unknown) => void;
  payload: Record<string, unknown>;
}

type TauriIpc = (message: TauriIpcMessage) => void;

declare global {
  interface Window {
    /** Tauri v1 low-level IPC bridge (used when the API package is absent). */
    __TAURI_IPC__?: TauriIpc;
    /** Tauri v2 style bridge, when present. */
    __TAURI__?: { invoke?: Invoke };
  }
}

/**
 * Resolve the local Tauri `invoke` without importing any SDK. When neither
 * bridge exists (e.g. a plain browser preview) the returned function rejects
 * with a clear, offline-only message rather than attempting any network call.
 */
export function createTauriInvoke(): Invoke {
  const apiInvoke = window.__TAURI__?.invoke;
  if (apiInvoke) {
    return apiInvoke;
  }

  const ipc = window.__TAURI_IPC__;
  if (ipc) {
    return <T>(command: string, args: Record<string, unknown> = {}): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        ipc({
          cmd: command,
          callback: (value) => resolve(value as T),
          error: (reason) => reject(reason instanceof Error ? reason : new Error(String(reason))),
          payload: args,
        });
      });
  }

  return () => Promise.reject(new Error('Tauri IPC is unavailable'));
}

/** Ask the shell for the current system selection (no text is sent to Rust). */
export function getSelection(invoke: Invoke): Promise<Selection> {
  return invoke<Selection>(SELECTION_COMMAND);
}
