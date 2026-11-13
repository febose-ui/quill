// Thin client used by content scripts and extension pages to reach the engine
// through the service worker.
import type { EngineCall, EngineResult, StreamMessage, StreamStart } from "./messages";
import { STREAM_PORT } from "./messages";

export async function engine<K extends EngineCall["kind"]>(call: EngineCall & { kind: K }): Promise<EngineResult<K>> {
  try {
    const res = (await chrome.runtime.sendMessage({ type: "engine", call })) as EngineResult<K> | undefined;
    return res ?? { ok: false, error: "No response from the Quill service worker." };
  } catch (e) {
    // "Extension context invalidated" after an update/reload of the extension.
    return { ok: false, error: String((e as Error)?.message ?? e) };
  }
}

export type StreamHandle = { cancel(): void; done: Promise<void> };

/**
 * Start a /rewrite or /reply stream. `onMessage` receives deltas, then exactly one
 * of done / error (unless cancelled).
 */
export function stream(start: StreamStart, onMessage: (m: StreamMessage) => void): StreamHandle {
  let port: chrome.runtime.Port | null = null;
  let finished = false;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));
  const finish = () => {
    if (finished) return;
    finished = true;
    try { port?.disconnect(); } catch { /* already gone */ }
    resolveDone();
  };
  try {
    port = chrome.runtime.connect({ name: STREAM_PORT });
  } catch (e) {
    queueMicrotask(() => { onMessage({ type: "error", error: String((e as Error)?.message ?? e) }); finish(); });
    return { cancel: finish, done };
  }
  port.onMessage.addListener((m: StreamMessage) => {
    if (finished) return;
    onMessage(m);
    if (m.type !== "delta") finish();
  });
  port.onDisconnect.addListener(() => {
    if (!finished) { onMessage({ type: "error", error: "Connection to the Quill service worker was lost." }); finish(); }
  });
  port.postMessage(start);
  return { cancel: finish, done };
}
