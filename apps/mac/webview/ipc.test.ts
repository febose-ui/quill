// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHECK_TEXT_COMMAND, checkText, createTauriInvoke, type CheckPayload } from './ipc';

afterEach(() => {
  delete window.__TAURI__;
  delete window.__TAURI_IPC__;
});

const payload: CheckPayload = {
  result: { text: 'hello', issues: [] },
  insights: {
    scores: { clarity: 90, engagement: 90, delivery: 90, overall: 90 },
    tone: { label: 'neutral', confidence: 0, evidence: [] },
    stats: { words: 1, characters: 5, sentences: 1, paragraphs: 1, readingMinutes: 1 },
    categoryCounts: {},
    goalAdherence: 100,
    issueCount: 0,
  },
};

describe('local Tauri IPC bridge', () => {
  it('invokes the check_text command with the supplied text', async () => {
    const invoke = vi.fn().mockResolvedValue(payload);

    await expect(checkText(invoke, 'hello')).resolves.toEqual(payload);
    expect(invoke).toHaveBeenCalledWith(CHECK_TEXT_COMMAND, { text: 'hello' });
  });

  it('prefers a Tauri v2 style invoke when present', async () => {
    const invoke = vi.fn().mockResolvedValue(payload);
    window.__TAURI__ = { invoke };
    await expect(checkText(createTauriInvoke(), 'hello')).resolves.toEqual(payload);
    expect(invoke).toHaveBeenCalledWith(CHECK_TEXT_COMMAND, { text: 'hello' });
  });

  it('falls back to the Tauri v1 low-level bridge', async () => {
    const ipc = vi.fn(
      (message: {
        cmd: string;
        payload: Record<string, unknown>;
        callback: (v: unknown) => void;
      }) => {
        expect(message.cmd).toBe(CHECK_TEXT_COMMAND);
        expect(message.payload).toEqual({ text: 'hello' });
        message.callback(payload);
      },
    );
    window.__TAURI_IPC__ = ipc;

    await expect(checkText(createTauriInvoke(), 'hello')).resolves.toEqual(payload);
    expect(ipc).toHaveBeenCalledTimes(1);
  });

  it('rejects with an offline-only message when no bridge exists', async () => {
    await expect(createTauriInvoke()('check_text')).rejects.toThrow('Tauri IPC is unavailable');
  });
});
