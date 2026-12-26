/**
 * Thin, local Tauri IPC bridge for the Mac webview.
 *
 * Rust is only allowed to read the system selection through the Swift
 * accessibility helper; all checking happens locally in TypeScript (see
 * `engine.ts`). No text is ever sent to Rust for analysis, and no network API
 * of any kind is used. A tiny `Invoke` function type keeps the webview
 * unit-testable with an injected fake invoker instead of a real Tauri runtime.
 */
/** Rust command that reads the current system selection via the Swift helper. */
export const SELECTION_COMMAND = 'check_selection';

/** Rust command that writes a replacement into the current system selection. */
export const REPLACE_SELECTION_COMMAND = 'replace_selection';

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

/** An event delivered by Tauri's local event bridge. */
export interface TauriEvent {
  payload: unknown;
  event?: string;
  id?: number;
}

/** Minimal `listen` port, compatible with Tauri's local event API. */
export type Listen = (event: string, handler: (event: TauriEvent) => void) => Promise<() => void>;

declare global {
  interface Window {
    /** Tauri v1 low-level IPC bridge (used when the API package is absent). */
    __TAURI_IPC__?: TauriIpc;
    /** Tauri v1 event-plugin bridge (in-process events, no network). */
    __TAURI_EVENT_PLUGIN_INTERNALS__?: {
      listen: (event: string, handler: (event: TauriEvent) => void) => Promise<() => void>;
    };
    /** Tauri v2 style bridge, when present. */
    __TAURI__?: {
      invoke?: Invoke;
      event?: { listen: Listen };
    };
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

/**
 * Resolve the local Tauri `listen` port without importing any SDK. In a plain
 * browser preview (no Tauri runtime) the returned listener simply registers the
 * handler and never fires, so the webview still mounts without throwing. Tests
 * inject a fake `Listen` directly instead of relying on these globals.
 */
export function createTauriListen(): Listen {
  const v2 = window.__TAURI__?.event?.listen;
  if (v2) return v2;

  const v1 = window.__TAURI_EVENT_PLUGIN_INTERNALS__?.listen;
  if (v1) return (event, handler) => Promise.resolve(v1(event, handler));

  return () => Promise.resolve(() => undefined);
}

/** Ask the shell for the current system selection (no text is sent to Rust). */
export function getSelection(invoke: Invoke): Promise<Selection> {
  return invoke<Selection>(SELECTION_COMMAND);
}

/**
 * Ask the shell to replace the current system selection with `text`. The Rust
 * command returns a boolean (or `{ ok: boolean }`); both shapes are accepted.
 * Text is only sent to Rust for the accessibility write-back, never for checks.
 * With `expected`, the helper writes only if the selection still holds that text.
 */
export async function replaceSelection(
  invoke: Invoke,
  text: string,
  expected?: string,
): Promise<boolean> {
  const result = await invoke<boolean | { ok?: boolean }>(
    REPLACE_SELECTION_COMMAND,
    expected === undefined ? { text } : { text, expected },
  );
  if (typeof result === 'boolean') return result;
  if (result && typeof result === 'object' && typeof result.ok === 'boolean') return result.ok;
  return false;
}
