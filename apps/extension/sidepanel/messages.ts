/**
 * Local message transport for the Quill side panel.
 *
 * Every message travels through `chrome.runtime` to the background service
 * worker. There is no HTTP, no telemetry and no AI/model code here. The
 * transport and the runtime listener are both injectable so the panel can be
 * exercised in happy-dom without a real Chrome runtime.
 */
import { isMessage, type Message } from '@quill/extension/shared/messages';

/** Send one contract message and resolve with its (optional) reply. */
export type SendMessage = (message: Message) => Promise<Message | undefined>;

/**
 * Production transport backed by `chrome.runtime.sendMessage`.
 * An absent or malformed reply resolves to `undefined`.
 */
export function chromeSendMessage(message: Message): Promise<Message | undefined> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response: unknown) => {
      resolve(isMessage(response) ? response : undefined);
    });
  });
}

/** Minimal surface of `chrome.runtime` used for inbound message delivery. */
export interface RuntimeLike {
  onMessage?: {
    addListener(listener: (message: unknown) => void): void;
    removeListener?(listener: (message: unknown) => void): void;
  };
}

/** Access the global `chrome.runtime` without assuming it exists (SSR/tests). */
export function getRuntimeLike(): RuntimeLike | undefined {
  return (globalThis as unknown as { chrome?: { runtime?: RuntimeLike } }).chrome?.runtime;
}

/**
 * Subscribe to inbound contract messages. The listener ignores anything that
 * is not a valid `Message`. Returns a function that detaches the listener.
 */
export function onContractMessage(handler: (message: Message) => void): () => void {
  const onMessage = getRuntimeLike()?.onMessage;
  if (!onMessage?.addListener) return () => undefined;

  const listener = (raw: unknown): void => {
    if (isMessage(raw)) handler(raw);
  };
  onMessage.addListener(listener);

  return () => {
    onMessage.removeListener?.(listener);
  };
}
