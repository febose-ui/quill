// @vitest-environment happy-dom
/**
 * Integration test for the production webview wiring. A fake Tauri event bus
 * and invoker stand in for the shell: firing the `quill://shortcut` event must
 * read the selection, run the local TypeScript engine and render both panels,
 * and the Apply/Ignore/Add-to-dictionary actions must call the real bridges.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHECK_SELECTION_SHORTCUT, SHORTCUT_EVENT } from '../shell/bridge/shortcut';
import type { Invoke, Listen, Selection, TauriEvent } from './ipc';
import type { BootstrapHandle } from './entry';

const TEXT = 'I recieve teh letter. This is is a test.';
const selection: Selection = { text: TEXT, start: 0, end: TEXT.length };

interface RootRefs {
  results: HTMLElement;
  insights: HTMLElement;
  editor: HTMLTextAreaElement;
}

let roots: RootRefs;
let handles: BootstrapHandle[];
let shortcutHandler: ((event: TauriEvent) => void) | null;
let invokeMock: ReturnType<typeof vi.fn>;
let listenMock: ReturnType<typeof vi.fn>;

function makeDom(): RootRefs {
  const results = document.createElement('div');
  results.id = 'quill-results';
  const insights = document.createElement('div');
  insights.id = 'quill-insights';
  const editor = document.createElement('textarea');
  editor.id = 'quill-editor';
  document.body.append(results, insights, editor);
  return { results, insights, editor };
}

beforeEach(() => {
  // Prevent entry.ts from auto-starting with the real (absent) Tauri bridges.
  (window as unknown as { __QUILL_NO_AUTOSTART__?: boolean }).__QUILL_NO_AUTOSTART__ = true;
  vi.resetModules();
  roots = makeDom();
  handles = [];
  shortcutHandler = null;

  invokeMock = vi.fn(async (command: string, _args?: Record<string, unknown>): Promise<unknown> => {
    if (command === 'check_selection') return selection;
    if (command === 'replace_selection') return true;
    return undefined;
  });
  listenMock = vi.fn(async (event: string, handler: (e: TauriEvent) => void) => {
    expect(event).toBe(SHORTCUT_EVENT);
    shortcutHandler = handler;
    return () => {
      shortcutHandler = null;
    };
  });
});

afterEach(() => {
  for (const handle of handles.splice(0)) {
    handle.dispose();
  }
  roots.results.remove();
  roots.insights.remove();
  roots.editor.remove();
  delete (window as unknown as { __QUILL_NO_AUTOSTART__?: boolean }).__QUILL_NO_AUTOSTART__;
});

async function start(): Promise<BootstrapHandle> {
  const { bootstrap } = await import('./entry');
  const invoke = invokeMock as unknown as Invoke;
  const listen = listenMock as unknown as Listen;
  const handle = await bootstrap({ invoke, listen });
  expect(handle).not.toBeNull();
  const live = handle as BootstrapHandle;
  handles.push(live);
  return live;
}

function fireShortcut(payload: string = CHECK_SELECTION_SHORTCUT): void {
  expect(shortcutHandler).not.toBeNull();
  shortcutHandler?.({ payload });
}

describe('production webview wiring', () => {
  it('listens for the shortcut, checks the selection and renders both panels', async () => {
    await start();
    expect(listenMock).toHaveBeenCalledWith(SHORTCUT_EVENT, expect.any(Function));

    fireShortcut();

    await vi.waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('check_selection');
      expect(roots.results.querySelectorAll('.issue').length).toBeGreaterThan(0);
      expect(roots.insights.querySelectorAll('.insight-issue').length).toBeGreaterThan(0);
    });
    // The bridge read the selection once; the local check did not re-read it.
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === 'check_selection')).toHaveLength(1);
    expect(roots.editor.value).toBe(TEXT);
  });

  it('ignores an unrecognised accelerator', async () => {
    await start();
    fireShortcut('Cmd+C');
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('wires Apply to the replace_selection command and re-checks the result', async () => {
    const handle = await start();
    await handle.app.check(TEXT);
    expect(roots.results.querySelector('.apply-button')).not.toBeNull();

    roots.results
      .querySelector('.apply-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith('replace_selection', { text: expect.any(String) });
    });
    const call = invokeMock.mock.calls.find(([cmd]) => cmd === 'replace_selection');
    const replacedText = call?.[1]?.text as string;
    expect(replacedText).toBeTypeOf('string');
    expect(replacedText).not.toBe(TEXT);
    await vi.waitFor(() => {
      expect(handle.app.store.getState().result.text).toBe(replacedText);
    });
  });

  it('wires Ignore to a local store filter without any IPC', async () => {
    const handle = await start();
    await handle.app.check(TEXT);
    const before = handle.app.store.getState().result.issues.length;
    expect(before).toBeGreaterThan(0);

    roots.results
      .querySelector('.ignore-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(handle.app.store.getState().result.issues.length).toBe(before - 1);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('wires Add-to-dictionary so the word is accepted on the next check', async () => {
    const handle = await start();
    await handle.app.check(TEXT);
    expect(
      handle.app.store
        .getState()
        .result.issues.some((issue) => issue.ruleId === 'spelling' && issue.original === 'recieve'),
    ).toBe(true);

    const rows = Array.from(roots.results.querySelectorAll('.issue'));
    const row = rows.find((element) =>
      element.querySelector('.issue-original')?.textContent?.includes('recieve'),
    );
    row
      ?.querySelector('.add-dictionary-button')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    await vi.waitFor(() => {
      const spelling = handle.app.store
        .getState()
        .result.issues.filter((issue) => issue.ruleId === 'spelling')
        .map((issue) => issue.original);
      expect(spelling).not.toContain('recieve');
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });
});
