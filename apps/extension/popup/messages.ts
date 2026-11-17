/**
 * Local message transport for the popup / options UI.
 *
 * Every message travels through chrome.runtime to the background service
 * worker and never leaves the browser. The transport is injected so the UI and
 * store can be exercised in happy-dom without a real Chrome runtime.
 */
import { isMessage, type Message } from '@quill/extension/shared/messages';

/** A function that sends one contract message and resolves with its reply. */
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
