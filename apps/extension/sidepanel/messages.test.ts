import { afterEach, describe, expect, it } from 'vitest';
import type { Message } from '@quill/extension/shared/messages';
import { chromeSendMessage, getRuntimeLike, onContractMessage } from './messages';

interface ChromeStub {
  runtime: {
    sendMessage: (message: Message, callback: (response: unknown) => void) => void;
    onMessage?: {
      addListener: (listener: (message: unknown) => void) => void;
      removeListener?: (listener: (message: unknown) => void) => void;
    };
  };
}

function setChrome(stub: ChromeStub | undefined): void {
  (globalThis as unknown as { chrome?: ChromeStub }).chrome = stub;
}

afterEach(() => {
  setChrome(undefined);
});

describe('chromeSendMessage', () => {
  it('resolves with a valid contract reply', async () => {
    const reply: Message = { type: 'AI_STATUS', connected: false, label: 'AI not connected' };
    setChrome({
      runtime: {
        sendMessage: (_message, callback) => callback(reply),
      },
    });

    await expect(chromeSendMessage({ type: 'GET_SETTINGS' })).resolves.toEqual(reply);
  });

  it('resolves with undefined for a malformed or absent reply', async () => {
    setChrome({
      runtime: {
        sendMessage: (_message, callback) => callback({ unexpected: true }),
      },
    });
    await expect(chromeSendMessage({ type: 'GET_SETTINGS' })).resolves.toBeUndefined();

    setChrome({ runtime: { sendMessage: (_message, callback) => callback(undefined) } });
    await expect(chromeSendMessage({ type: 'GET_SETTINGS' })).resolves.toBeUndefined();
  });
});

describe('onContractMessage', () => {
  it('only delivers valid messages and can be unsubscribed', () => {
    let listener: ((message: unknown) => void) | undefined;
    let removed: ((message: unknown) => void) | undefined;
    setChrome({
      runtime: {
        sendMessage: () => undefined,
        onMessage: {
          addListener: (fn) => {
            listener = fn;
          },
          removeListener: (fn) => {
            removed = fn;
          },
        },
      },
    });
    expect(getRuntimeLike()?.onMessage).toBeTruthy();

    const received: Message[] = [];
    const unsubscribe = onContractMessage((message) => received.push(message));
    if (!listener) throw new Error('Listener was not registered');

    listener({ nonsense: true });
    listener({ type: 'GET_SETTINGS' });
    expect(received).toEqual([{ type: 'GET_SETTINGS' }]);

    unsubscribe();
    expect(removed).toBe(listener);
  });

  it('is a no-op without a Chrome runtime', () => {
    setChrome(undefined);
    expect(() => onContractMessage(() => undefined)).not.toThrow();
  });
});
