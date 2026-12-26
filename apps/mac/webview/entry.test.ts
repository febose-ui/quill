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
  localStorage.clear();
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

  function type(text: string): void {
    roots.editor.value = text;
    roots.editor.dispatchEvent(new Event('input'));
  }

  function press(selector: string, root: HTMLElement = roots.results): void {
    const button = root.querySelector<HTMLElement>(selector);
    expect(button).not.toBeNull();
    button?.focus();
    button?.click();
  }

  function originals(): string[] {
    return [...roots.results.querySelectorAll('.issue-original')].map((el) => el.textContent ?? '');
  }

  it('applies a fix to typed text in the box, never in another app', async () => {
    await start();
    type(TEXT);
    press('.apply-button');

    expect(roots.editor.value).toBe('I receive teh letter. This is is a test.');
    expect(invokeMock).not.toHaveBeenCalled();
    expect(originals()).not.toContain('\u201crecieve\u201d');
  });

  it('stops writing to the other app once its text is edited in the box', async () => {
    await start();
    fireShortcut();
    await vi.waitFor(() => expect(roots.editor.value).toBe(TEXT));
    type(`${TEXT} More.`);
    press('.apply-button');

    expect(roots.editor.value).toBe('I receive teh letter. This is is a test. More.');
    expect(invokeMock.mock.calls.map(([cmd]) => cmd)).toEqual(['check_selection']);
  });

  it('names the text a selection must still hold, and shows each fix in the box', async () => {
    await start();
    fireShortcut();
    await vi.waitFor(() => expect(roots.editor.value).toBe(TEXT));
    press('.apply-button');
    press('.apply-button'); // A second press during the write is not a second fix.

    const fixed = 'I receive teh letter. This is is a test.';
    await vi.waitFor(() => expect(roots.editor.value).toBe(fixed));
    const writes = invokeMock.mock.calls.filter(([cmd]) => cmd === 'replace_selection');
    expect(writes).toEqual([['replace_selection', { text: fixed, expected: TEXT }]]);
  });

  it.each([
    ['refused', async () => false, 'did not accept'],
    ['failed', async () => Promise.reject('The selection has changed'), 'has changed'],
  ])('says so when a write is %s and keeps the suggestion', async (_name, reply, message) => {
    await start();
    fireShortcut();
    await vi.waitFor(() => expect(roots.editor.value).toBe(TEXT));
    invokeMock.mockImplementation(reply);
    press('.apply-button');

    await vi.waitFor(() =>
      expect(roots.results.querySelector('[role="alert"]')?.textContent).toContain(message),
    );
    expect(roots.editor.value).toBe(TEXT);
    expect(originals()).toContain('\u201crecieve\u201d');

    type('Fine.');
    expect(roots.results.querySelector('[role="alert"]')).toBeNull();
  });

  it('keeps an ignored suggestion away after more typing, in both panels', async () => {
    await start();
    type(TEXT);
    press('.ignore-button');
    expect(roots.insights.querySelector('.issue-count')?.textContent).toBe('2 issues');

    type(`${TEXT} More.`);
    expect(originals()).not.toContain('\u201crecieve\u201d');
  });

  it('moves focus to the next suggestion, then to the box', async () => {
    await start();
    type(TEXT);
    press('.ignore-button');
    expect(document.activeElement?.closest('.issue')).toBe(roots.results.querySelector('.issue'));
    press('.ignore-button');
    press('.ignore-button');
    expect(roots.results.querySelector('.issue')).toBeNull();
    expect(document.activeElement).toBe(roots.editor);
  });

  it('remembers added words after a restart and lets them be removed', async () => {
    localStorage.clear();
    vi.resetModules();
    await start();
    type(TEXT);
    press('.add-dictionary-button');
    expect(originals()).not.toContain('\u201crecieve\u201d');

    handles.splice(0).forEach((handle) => handle.dispose());
    vi.resetModules();
    await start();
    type(TEXT);
    expect(originals()).not.toContain('\u201crecieve\u201d');

    press('.remove-word-button');
    expect(originals()).toContain('\u201crecieve\u201d');
    expect(roots.results.querySelector('.dictionary')).toBeNull();
  });

  it('shows readability once there is enough text, and does not praise an empty box', async () => {
    await start();
    expect(roots.results.querySelector('.empty-state')?.textContent).toContain('Type above');
    type('The cat sat on the mat. The dog lay by the door all day.');
    expect(roots.results.querySelector('.readability-stats')?.textContent).toContain('Very easy');
  });
});
