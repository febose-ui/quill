// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SELECTION_COMMAND,
  createTauriInvoke,
  getSelection,
  type Invoke,
  type Selection,
} from './ipc';

afterEach(() => {
  delete window.__TAURI__;
  delete window.__TAURI_IPC__;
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
