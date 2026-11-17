// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  REPLACE_SELECTION_COMMAND,
  SELECTION_COMMAND,
  createTauriInvoke,
  createTauriListen,
  getSelection,
  replaceSelection,
  type Invoke,
  type Selection,
} from './ipc';

afterEach(() => {
  delete window.__TAURI__;
  delete window.__TAURI_IPC__;
  delete window.__TAURI_EVENT_PLUGIN_INTERNALS__;
});

const selection: Selection = { text: 'teh the the', start: 2, end: 13 };

describe('thin local Tauri IPC bridge', () => {
  it('only asks Rust for the system selection', async () => {
    const invoke: Invoke = vi.fn().mockResolvedValue(selection);

    await expect(getSelection(invoke)).resolves.toEqual(selection);
    expect(invoke).toHaveBeenCalledWith(SELECTION_COMMAND);
    expect(SELECTION_COMMAND).toBe('check_selection');
  });

  it('never exposes a text-checking command', async () => {
    const calls: string[] = [];
    const invoke: Invoke = <T>(command: string): Promise<T> => {
      calls.push(command);
      return Promise.resolve(selection as unknown as T);
    };
    await getSelection(invoke);
    expect(calls).toEqual(['check_selection']);
    expect(calls).not.toContain('check_text');
  });

  it('prefers a Tauri v2 style invoke when present', async () => {
    const invoke = vi.fn().mockResolvedValue(selection);
    window.__TAURI__ = { invoke };
    await expect(getSelection(createTauriInvoke())).resolves.toEqual(selection);
    expect(invoke).toHaveBeenCalledWith(SELECTION_COMMAND);
  });

  it('falls back to the Tauri v1 low-level bridge', async () => {
    const ipc = vi.fn(
      (message: {
        cmd: string;
        payload: Record<string, unknown>;
        callback: (v: unknown) => void;
      }) => {
        expect(message.cmd).toBe(SELECTION_COMMAND);
        expect(message.payload).toEqual({});
        message.callback(selection);
      },
    );
    window.__TAURI_IPC__ = ipc;

    await expect(getSelection(createTauriInvoke())).resolves.toEqual(selection);
    expect(ipc).toHaveBeenCalledTimes(1);
  });

  it('rejects with an offline-only message when no bridge exists', async () => {
    await expect(createTauriInvoke()('check_selection')).rejects.toThrow(
      'Tauri IPC is unavailable',
    );
  });
});

describe('replace_selection IPC', () => {
  it('sends only the corrected text to the write-back command', async () => {
    const invoke = vi.fn().mockResolvedValue(true);

    await expect(replaceSelection(invoke, 'Hello Quill')).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith(REPLACE_SELECTION_COMMAND, { text: 'Hello Quill' });
    expect(REPLACE_SELECTION_COMMAND).toBe('replace_selection');
  });

  it('accepts an { ok } response and treats false as a failed write', async () => {
    await expect(replaceSelection(vi.fn().mockResolvedValue({ ok: true }), 'x')).resolves.toBe(
      true,
    );
    await expect(replaceSelection(vi.fn().mockResolvedValue({ ok: false }), 'x')).resolves.toBe(
      false,
    );
    await expect(replaceSelection(vi.fn().mockResolvedValue(undefined), 'x')).resolves.toBe(false);
  });
});

describe('local Tauri listen bridge', () => {
  it('uses the Tauri v2 event API when present', async () => {
    const handler = vi.fn();
    const listen = vi.fn().mockResolvedValue(() => undefined);
    window.__TAURI__ = { event: { listen } };

    const unlisten = await createTauriListen()('quill://shortcut', handler);

    expect(listen).toHaveBeenCalledWith('quill://shortcut', handler);
    expect(typeof unlisten).toBe('function');
  });

  it('falls back to the Tauri v1 event-plugin bridge', async () => {
    let captured: ((event: { payload: unknown }) => void) | undefined;
    const listen = vi.fn(async (_event: string, h: (event: { payload: unknown }) => void) => {
      captured = h;
      return () => undefined;
    });
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { listen };

    await createTauriListen()('quill://shortcut', vi.fn());
    expect(listen).toHaveBeenCalledTimes(1);
    expect(captured).toBeTypeOf('function');
  });

  it('returns a harmless no-op listener outside Tauri', async () => {
    const handler = vi.fn();
    const unlisten = await createTauriListen()('quill://shortcut', handler);
    expect(typeof unlisten).toBe('function');
    expect(handler).not.toHaveBeenCalled();
  });
});
