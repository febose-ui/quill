/**
 * Offline Chrome messaging mock for the e2e harness.
 *
 * Records every message sent through chrome.runtime.sendMessage so tests can
 * assert the local message flow. No real extension APIs and no network.
 */
import { vi } from 'vitest';
import type { Message } from '@quill/extension/shared/messages';

function makeSendMessageMock(messages: Message[]) {
  return vi.fn((message: Message) => {
    messages.push(message);
    return Promise.resolve();
  });
}

export interface MockChrome {
  /** Every message recorded so far, in send order. */
  readonly messages: Message[];
  /** The mock installed as chrome.runtime.sendMessage. */
  readonly sendMessage: ReturnType<typeof makeSendMessageMock>;
  /** Restore the original global chrome object. */
  restore(): void;
}

/** Install a recording stub for the global `chrome.runtime.sendMessage`. */
export function installMockChrome(): MockChrome {
  const messages: Message[] = [];
  const sendMessage = makeSendMessageMock(messages);
  vi.stubGlobal('chrome', { runtime: { sendMessage } });

  return {
    messages,
    sendMessage,
    restore(): void {
      vi.unstubAllGlobals();
    },
  };
}
