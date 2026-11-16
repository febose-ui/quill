/**
 * Local Tauri IPC bridge for the Mac webview.
 *
 * The only channel to the shell is Tauri's in-process IPC; no network APIs of
 * any kind are used. A tiny `Invoke` function type is used so the webview can
 * be unit-tested with an injected fake invoker instead of a real Tauri runtime.
 */
import type { CheckResult, InsightsPayload } from '@quill/core';

/** Name of the Rust command that runs the local, rule-based engine. */
export const CHECK_TEXT_COMMAND = 'check_text';

/** Serializable payload returned by the `check_text` Tauri command. */
export interface CheckPayload {
  result: CheckResult;
  insights: InsightsPayload;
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

/** Ask the shell to run the local rule engine over `text`. */
export function checkText(invoke: Invoke, text: string): Promise<CheckPayload> {
  return invoke<CheckPayload>(CHECK_TEXT_COMMAND, { text });
}
