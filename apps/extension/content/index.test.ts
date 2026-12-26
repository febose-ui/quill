// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Issue } from '@quill/core';
import { observeGmailCompose } from '@quill/extension/gmail';
import { getOverlay, registerEditor, requestCheck, start, stop, unregisterEditor } from './index';

type Listener = (message: unknown) => void;

interface SentMessage {
  type: string;
  requestId?: string;
  text?: string;
}

interface CheckResultMessage {
  type: 'CHECK_RESULT';
  requestId?: string;
  issues: Issue[];
}

let sendMessage: Mock<(message: SentMessage) => Promise<CheckResultMessage | void>>;
let listeners: Listener[];

function stubChrome(): void {
  sendMessage = vi.fn((_message: SentMessage): Promise<CheckResultMessage | void> =>
    Promise.resolve(),
  );
  listeners = [];
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    writable: true,
    value: {
      runtime: {
        sendMessage,
        onMessage: {
          addListener: (fn: Listener) => {
            listeners.push(fn);
          },
          removeListener: (fn: Listener) => {
            listeners = listeners.filter((listener) => listener !== fn);
          },
        },
      },
    },
  });
}

function fakeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function stubClientRects(rects: DOMRect[] = [fakeRect(5, 2, 30, 14)]): void {
  const indexed: Record<string, DOMRect> = {};
  rects.forEach((rect, index) => {
    indexed[String(index)] = rect;
  });
  const rectList = {
    length: rects.length,
    item: (index: number) => rects[index] ?? null,
    ...indexed,
    [Symbol.iterator]: function* () {
      yield* rects;
    },
  } as unknown as DOMRectList;
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: () => rectList,
  });
  Object.defineProperty(Element.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: () => rectList,
  });
}

function sampleIssue(): Issue {
  return {
    ruleId: 'spelling',
    category: 'spelling',
    severity: 'warning',
    title: 'Misspelling',
    message: 'Check spelling',
    start: 0,
    end: 5,
    original: 'hello',
    replacements: [],
  };
}

function fixableIssue(): Issue {
  return {
    ...sampleIssue(),
    start: 0,
    end: 3,
    original: 'teh',
    replacements: [{ value: 'the' }],
  };
}

function deliver(message: unknown): void {
  listeners.forEach((listener) => listener(message));
}

/** Sent messages of a given type (focus/input emit both CHECK_REQUEST and EDITOR_TEXT). */
function messagesOfType(type: string): SentMessage[] {
  return sendMessage.mock.calls
    .map((call) => call[0])
    .filter((message): message is SentMessage => message?.type === type);
}

function makeTextarea(value = 'hello'): HTMLTextAreaElement {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  document.body.appendChild(textarea);
  vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue({
    left: 10,
    top: 20,
    width: 200,
    height: 60,
    right: 210,
    bottom: 80,
    x: 10,
    y: 20,
    toJSON: () => ({}),
  } as DOMRect);
  return textarea;
}

function makeContentEditable(text = 'teh cat'): HTMLElement {
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.appendChild(document.createTextNode(text));
  document.body.appendChild(editor);
  return editor;
}

/** Gmail-like compose fixture: an .ark-apa-container wrapping a Message Body editor. */
function makeGmailCompose(text = 'teh cat'): HTMLElement {
  document.body.innerHTML =
    '<div class="ark-apa-container">' +
    `<div aria-label="Message Body" contenteditable="true">${text}</div>` +
    '</div>';
  const editor = document.querySelector<HTMLElement>('[contenteditable]');
  if (!editor) throw new Error('Gmail compose fixture missing editor');
  return editor;
}

/** Focus a field and cache a checked fixable issue for it. */
function focusAndCache(field: HTMLElement): void {
  start();
  field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
  deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });
}

describe('content controller', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    stubChrome();
    stubClientRects();
  });

  afterEach(() => {
    stop();
    vi.restoreAllMocks();
  });

  it('sends CHECK_REQUEST with the contract shape when a field is focused', () => {
    const textarea = makeTextarea();
    start();

    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    const message = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    expect(message).toMatchObject({ type: 'CHECK_REQUEST', text: 'hello' });
    expect(typeof message.requestId).toBe('string');
    expect(Object.keys(message).sort()).toEqual(['requestId', 'text', 'type']);
  });

  it('underlines issues from a CHECK_RESULT with a non-interactive overlay', () => {
    const textarea = makeTextarea();
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = messagesOfType('CHECK_REQUEST')[0] as SentMessage;

    listeners.forEach((listener) =>
      listener({
        type: 'CHECK_RESULT',
        requestId: request.requestId,
        issues: [sampleIssue()],
      }),
    );

    const overlay = getOverlay(textarea);
    expect(overlay).toBeDefined();
    expect(overlay?.style.pointerEvents).toBe('none');
    expect(overlay?.querySelectorAll('[data-quill-underline]')).toHaveLength(1);
    expect(textarea.value).toBe('hello');
  });

  it('removes underlines when a settings change turns them off', () => {
    let onChanged: ((changes: Record<string, unknown>, area: string) => void) | undefined;
    Object.assign(chrome, {
      storage: {
        onChanged: {
          addListener: (fn: typeof onChanged) => (onChanged = fn),
          removeListener: () => (onChanged = undefined),
        },
      },
    });
    const textarea = makeTextarea();
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const first = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    deliver({ type: 'CHECK_RESULT', requestId: first.requestId, issues: [sampleIssue()] });
    expect(getOverlay(textarea)).toBeDefined();

    onChanged?.({ wordLog: {} }, 'local');
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    onChanged?.({ settings: {} }, 'local');
    const second = messagesOfType('CHECK_REQUEST')[1] as SentMessage;
    deliver({
      type: 'CHECK_RESULT',
      requestId: second.requestId,
      issues: [sampleIssue()],
      showUnderlines: false,
    });
    expect(getOverlay(textarea)).toBeUndefined();

    stop();
    expect(onChanged).toBeUndefined();
  });

  it('underlines issues from a CHECK_RESULT returned by the sendMessage promise', async () => {
    // The background replies to CHECK_REQUEST via sendResponse, which Chrome
    // exposes as the value the sendMessage promise resolves to.
    sendMessage.mockImplementation((message: SentMessage) =>
      Promise.resolve({
        type: 'CHECK_RESULT',
        requestId: message.requestId,
        issues: [sampleIssue()],
      }),
    );

    const textarea = makeTextarea();
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    // The response is delivered on a microtask, not via onMessage.
    await vi.waitFor(() => {
      expect(getOverlay(textarea)).toBeDefined();
    });

    const overlay = getOverlay(textarea);
    expect(overlay?.style.pointerEvents).toBe('none');
    expect(overlay?.querySelectorAll('[data-quill-underline]')).toHaveLength(1);
    expect(textarea.value).toBe('hello');
    // The onMessage listener is retained for compatibility.
    expect(listeners).toHaveLength(1);
  });

  it('is idempotent and stop() tears down listeners and overlays', () => {
    const textarea = makeTextarea();
    start();
    start();
    expect(listeners).toHaveLength(1);

    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    expect(messagesOfType('EDITOR_TEXT')).toHaveLength(1);

    stop();
    expect(listeners).toHaveLength(0);
    expect(getOverlay(textarea)).toBeUndefined();
    expect(document.querySelector('[data-quill-overlay]')).toBeNull();

    // After stop, events no longer trigger checks or text mirrors.
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    expect(messagesOfType('EDITOR_TEXT')).toHaveLength(1);
    expect(() => stop()).not.toThrow();
  });

  it('debounces input checks for the active field', () => {
    vi.useFakeTimers();
    try {
      const textarea = makeTextarea();
      start();
      textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);

      textarea.value = 'new text';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
      expect(messagesOfType('EDITOR_TEXT')).toHaveLength(1); // still the focus text, debounced
      vi.advanceTimersByTime(120);
      expect(messagesOfType('CHECK_REQUEST')).toHaveLength(2);
      expect(messagesOfType('CHECK_REQUEST')[1]?.text).toBe('new text');
      expect(messagesOfType('EDITOR_TEXT')).toHaveLength(2);
      expect(messagesOfType('EDITOR_TEXT')[1]?.text).toBe('new text');
    } finally {
      vi.useRealTimers();
    }
  });

  it('mounts a suggestion card for the first issue and removes it on stop()', () => {
    const textarea = makeTextarea('teh cat');
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = messagesOfType('CHECK_REQUEST')[0] as SentMessage;

    listeners.forEach((listener) =>
      listener({
        type: 'CHECK_RESULT',
        requestId: request.requestId,
        issues: [fixableIssue()],
      }),
    );

    const card = document.querySelector('.quill-suggestion-card');
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('AI not connected');
    expect(textarea.value).toBe('teh cat');

    stop();
    expect(document.querySelector('.quill-suggestion-card')).toBeNull();
  });

  it('dismisses the previous card when a new CHECK_RESULT arrives', () => {
    const textarea = makeTextarea('teh cat');
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const first = messagesOfType('CHECK_REQUEST')[0] as SentMessage;

    const deliverResult = (requestId: string | undefined): void => {
      listeners.forEach((listener) =>
        listener({ type: 'CHECK_RESULT', requestId, issues: [fixableIssue()] }),
      );
    };

    deliverResult(first.requestId);
    expect(document.querySelectorAll('.quill-suggestion-card')).toHaveLength(1);

    requestCheck(textarea);
    const second = messagesOfType('CHECK_REQUEST')[1] as SentMessage;
    deliverResult(second.requestId);
    expect(document.querySelectorAll('.quill-suggestion-card')).toHaveLength(1);
  });

  it('keeps a closed card closed until an underlined word is clicked', () => {
    const textarea = makeTextarea('teh cat');
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const answer = (): void => {
      const request = messagesOfType('CHECK_REQUEST').at(-1) as SentMessage;
      deliver({ type: 'CHECK_RESULT', requestId: request.requestId, issues: [fixableIssue()] });
    };
    const card = (): Element | null => document.querySelector('.quill-suggestion-card');
    answer();
    expect(card()).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    deliver({ type: 'IGNORE_ISSUE', ruleId: 'other', start: 0, end: 1 });
    answer();
    expect(card()).toBeNull();

    textarea.setSelectionRange(6, 6);
    textarea.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(card()).toBeNull();
    textarea.setSelectionRange(1, 1);
    textarea.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(card()).not.toBeNull();
  });

  it('does not show a card for a CHECK_RESULT with no issues', () => {
    const textarea = makeTextarea();
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = messagesOfType('CHECK_REQUEST')[0] as SentMessage;

    listeners.forEach((listener) =>
      listener({ type: 'CHECK_RESULT', requestId: request.requestId, issues: [] }),
    );

    expect(document.querySelector('.quill-suggestion-card')).toBeNull();
    expect(getOverlay(textarea)).toBeDefined();
  });

  it('applies APPLY_REPLACEMENT to the active textarea and fires an input event', () => {
    const textarea = makeTextarea('teh cat');
    const inputEvents: Event[] = [];
    textarea.addEventListener('input', (event) => inputEvents.push(event));
    focusAndCache(textarea);

    deliver({
      type: 'APPLY_REPLACEMENT',
      ruleId: 'spelling',
      start: 0,
      end: 3,
      value: 'the',
    });

    expect(textarea.value).toBe('the cat');
    expect(inputEvents).toHaveLength(1);
  });

  it('applies APPLY_REPLACEMENT to the active contenteditable', () => {
    const editor = makeContentEditable();
    const inputEvents: Event[] = [];
    editor.addEventListener('input', (event) => inputEvents.push(event));
    focusAndCache(editor);

    deliver({
      type: 'APPLY_REPLACEMENT',
      ruleId: 'spelling',
      start: 0,
      end: 3,
      value: 'the',
    });

    expect(editor.textContent).toBe('the cat');
    expect(inputEvents).toHaveLength(1);
  });

  it('does nothing when the field text has drifted from the checked issue', () => {
    const textarea = makeTextarea('teh cat');
    focusAndCache(textarea);

    // The editor changed after the check; the covered text no longer matches.
    textarea.value = 'xyz cat';
    deliver({
      type: 'APPLY_REPLACEMENT',
      ruleId: 'spelling',
      start: 0,
      end: 3,
      value: 'the',
    });

    expect(textarea.value).toBe('xyz cat');
  });

  it('does nothing when no cached checked issue matches the coordinates', () => {
    const textarea = makeTextarea('teh cat');
    focusAndCache(textarea);

    deliver({
      type: 'APPLY_REPLACEMENT',
      ruleId: 'spelling',
      start: 99,
      end: 101,
      value: 'the',
    });

    expect(textarea.value).toBe('teh cat');
  });

  it('applies REPLACE_DOCUMENT to the active textarea when its text matches', () => {
    const textarea = makeTextarea('teh cat');
    const inputEvents: Event[] = [];
    textarea.addEventListener('input', (event) => inputEvents.push(event));
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    deliver({ type: 'REPLACE_DOCUMENT', expectedText: 'teh cat', text: 'the cat' });

    expect(textarea.value).toBe('the cat');
    expect(inputEvents).toHaveLength(1);
  });

  it('applies REPLACE_DOCUMENT to the active contenteditable when its text matches', () => {
    const editor = makeContentEditable('teh cat');
    const inputEvents: Event[] = [];
    editor.addEventListener('input', (event) => inputEvents.push(event));
    start();
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    deliver({ type: 'REPLACE_DOCUMENT', expectedText: 'teh cat', text: 'the cat' });

    expect(editor.textContent).toBe('the cat');
    expect(inputEvents).toHaveLength(1);
  });

  it('does nothing for REPLACE_DOCUMENT when the field text has drifted', () => {
    const textarea = makeTextarea('teh cat');
    const inputEvents: Event[] = [];
    textarea.addEventListener('input', (event) => inputEvents.push(event));
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

    deliver({ type: 'REPLACE_DOCUMENT', expectedText: 'stale text', text: 'the cat' });

    expect(textarea.value).toBe('teh cat');
    expect(inputEvents).toHaveLength(0);
  });

  it('does nothing for REPLACE_DOCUMENT when there is no active field', () => {
    start();
    expect(() =>
      deliver({ type: 'REPLACE_DOCUMENT', expectedText: 'anything', text: 'new' }),
    ).not.toThrow();
  });

  it('removes the REPLACE_DOCUMENT listener on stop()', () => {
    const textarea = makeTextarea('teh cat');
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const captured = [...listeners];

    stop();
    expect(listeners).toHaveLength(0);

    captured.forEach((listener) =>
      listener({ type: 'REPLACE_DOCUMENT', expectedText: 'teh cat', text: 'the cat' }),
    );
    expect(textarea.value).toBe('teh cat');
  });

  it('checks the text again after an issue is ignored', () => {
    focusAndCache(makeTextarea('teh cat'));
    const before = messagesOfType('CHECK_REQUEST').length;
    deliver({ type: 'IGNORE_ISSUE', ruleId: 'spelling', start: 0, end: 3 });
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(before + 1);
  });

  it('restores the original text for UNDO_REPLACEMENT when the replacement still matches', () => {
    const textarea = makeTextarea('teh cat');
    focusAndCache(textarea);
    deliver({
      type: 'APPLY_REPLACEMENT',
      ruleId: 'spelling',
      start: 0,
      end: 3,
      value: 'the',
    });
    expect(textarea.value).toBe('the cat');

    deliver({
      type: 'UNDO_REPLACEMENT',
      ruleId: 'spelling',
      start: 0,
      end: 3,
      value: 'the',
    });
    expect(textarea.value).toBe('teh cat');
  });

  it('does nothing for UNDO_REPLACEMENT when the covered text has drifted', () => {
    const textarea = makeTextarea('teh cat');
    focusAndCache(textarea);
    deliver({
      type: 'APPLY_REPLACEMENT',
      ruleId: 'spelling',
      start: 0,
      end: 3,
      value: 'the',
    });
    textarea.value = 'xyz cat';

    deliver({
      type: 'UNDO_REPLACEMENT',
      ruleId: 'spelling',
      start: 0,
      end: 3,
      value: 'the',
    });
    expect(textarea.value).toBe('xyz cat');
  });

  it('removes the APPLY_REPLACEMENT listener on stop()', () => {
    const textarea = makeTextarea('teh cat');
    focusAndCache(textarea);
    const captured = [...listeners];

    stop();
    expect(listeners).toHaveLength(0);

    captured.forEach((listener) =>
      listener({
        type: 'APPLY_REPLACEMENT',
        ruleId: 'spelling',
        start: 0,
        end: 3,
        value: 'the',
      }),
    );
    expect(textarea.value).toBe('teh cat');
  });

  it('mirrors the active field text as a debounced EDITOR_TEXT message', () => {
    vi.useFakeTimers();
    try {
      const textarea = makeTextarea('hello world');
      start();
      textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

      // Focus mirrors immediately so the panel sees the newly active editor.
      expect(messagesOfType('EDITOR_TEXT')).toHaveLength(1);
      expect(messagesOfType('EDITOR_TEXT')[0]).toMatchObject({
        type: 'EDITOR_TEXT',
        text: 'hello world',
      });

      // Rapid typing is debounced into one mirror carrying only the latest text.
      textarea.value = 'hello there';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.value = 'hello again';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      expect(messagesOfType('EDITOR_TEXT')).toHaveLength(1);
      vi.advanceTimersByTime(120);

      const mirrors = messagesOfType('EDITOR_TEXT');
      expect(mirrors).toHaveLength(2);
      expect(mirrors[1]).toMatchObject({ type: 'EDITOR_TEXT', text: 'hello again' });
      expect(Object.keys(mirrors[1] as SentMessage).sort()).toEqual(['text', 'type']);

      // Mirroring is read-only: the field's text is never mutated.
      expect(textarea.value).toBe('hello again');
    } finally {
      vi.useRealTimers();
    }
  });

  it('activates an observed Gmail compose editor and renders the underline/card flow', () => {
    const editor = makeGmailCompose('teh cat');
    start();

    // Exactly what the entry's observer callback does. Native detection already
    // saw this contenteditable, so this must not double-register it.
    const stopObserving = observeGmailCompose((el) => registerEditor(el));

    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    expect(messagesOfType('CHECK_REQUEST')[0]).toMatchObject({
      type: 'CHECK_REQUEST',
      text: 'teh cat',
    });
    expect(messagesOfType('EDITOR_TEXT')[0]).toMatchObject({
      type: 'EDITOR_TEXT',
      text: 'teh cat',
    });

    const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });

    const overlay = getOverlay(editor);
    expect(overlay).toBeDefined();
    expect(overlay?.style.pointerEvents).toBe('none');
    expect(overlay?.querySelectorAll('[data-quill-underline]')).toHaveLength(1);

    const card = document.querySelector('.quill-suggestion-card');
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('AI not connected');
    expect(editor.textContent).toBe('teh cat');

    stopObserving();
  });

  it('entry.ts auto-mounts the Gmail observer and wires it to the controller', async () => {
    makeGmailCompose('teh cat');
    vi.resetModules();
    const entry = await import('./entry');

    // The entry's bootstrap() started the controller and mounted the observer,
    // which registered the fixture editor as active.
    const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    expect(check).toMatchObject({ type: 'CHECK_REQUEST', text: 'teh cat' });
    expect(messagesOfType('EDITOR_TEXT')[0]).toMatchObject({
      type: 'EDITOR_TEXT',
      text: 'teh cat',
    });

    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });
    // The entry uses a freshly imported controller/overlay module, so assert on
    // the DOM rather than this file's original overlay store.
    expect(document.querySelector('[data-quill-overlay]')).not.toBeNull();
    expect(document.querySelector('.quill-suggestion-card')).not.toBeNull();

    entry.teardown();
    expect(listeners).toHaveLength(0);
  });

  it('unregisterEditor and observer teardown clean up overlays, cards and listeners', async () => {
    const editor = makeGmailCompose('teh cat');
    start();
    const stopObserving = observeGmailCompose((el) => registerEditor(el));
    const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });

    expect(getOverlay(editor)).toBeDefined();
    expect(document.querySelector('.quill-suggestion-card')).not.toBeNull();

    stopObserving();
    unregisterEditor(editor);
    expect(getOverlay(editor)).toBeUndefined();
    expect(document.querySelector('.quill-suggestion-card')).toBeNull();

    // A late CHECK_RESULT cannot resurrect an unregistered editor's state.
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });
    expect(getOverlay(editor)).toBeUndefined();
    expect(document.querySelector('.quill-suggestion-card')).toBeNull();

    // The stopped observer no longer reports compose editors added later.
    const late = document.createElement('div');
    document.body.appendChild(late);
    late.innerHTML =
      '<div class="ark-apa-container">' +
      '<div aria-label="Message Body" contenteditable="true">Late</div></div>';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);

    stop();
    expect(listeners).toHaveLength(0);
  });

  it('re-measures underline rects on window resize (reflow)', () => {
    const editor = makeContentEditable('hello world');
    start();
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [sampleIssue()] });

    const underline = (): HTMLElement | null =>
      getOverlay(editor)?.querySelector('[data-quill-underline]') ?? null;
    // Stubbed rect (5, 2) over a field at (0, 0): left 5, top 2 + 14 - 2 = 14.
    expect(underline()).not.toBeNull();
    expect(underline()?.style.left).toBe('5px');
    expect(underline()?.style.top).toBe('14px');

    // Simulate the word wrapping to a new line at new x/y coordinates.
    stubClientRects([fakeRect(45, 70, 30, 14)]);
    window.dispatchEvent(new Event('resize'));

    expect(underline()?.style.left).toBe('45px');
    expect(underline()?.style.top).toBe('82px'); // 70 + 14 - 2
  });

  it('re-measures underline rects when the active field scrolls internally', () => {
    const editor = makeContentEditable('hello world');
    start();
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [sampleIssue()] });

    const underline = (): HTMLElement | null =>
      getOverlay(editor)?.querySelector('[data-quill-underline]') ?? null;
    expect(underline()?.style.left).toBe('5px');

    stubClientRects([fakeRect(45, 70, 30, 14)]);
    // Scroll events do not bubble; the window capture listener must still see
    // the field's internal scroll and redraw the underline children.
    editor.dispatchEvent(new Event('scroll'));

    expect(underline()?.style.left).toBe('45px');
    expect(underline()?.style.top).toBe('82px');
  });

  it('drops the pending check entry when sendMessage rejects', async () => {
    sendMessage.mockImplementation(() => Promise.reject(new Error('background unavailable')));
    const textarea = makeTextarea('hello');
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = messagesOfType('CHECK_REQUEST')[0] as SentMessage;

    // Let the rejection handler run.
    await new Promise((resolve) => setTimeout(resolve, 0));

    // A late CHECK_RESULT for the failed request must be ignored: the
    // correlation entries were removed in the error path.
    deliver({ type: 'CHECK_RESULT', requestId: request.requestId, issues: [sampleIssue()] });
    expect(getOverlay(textarea)).toBeUndefined();
  });

  it('drops the pending check entry when sendMessage throws synchronously', () => {
    sendMessage.mockImplementation(() => {
      throw new Error('background unavailable');
    });
    const textarea = makeTextarea('hello');
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = messagesOfType('CHECK_REQUEST')[0] as SentMessage;

    deliver({ type: 'CHECK_RESULT', requestId: request.requestId, issues: [sampleIssue()] });
    expect(getOverlay(textarea)).toBeUndefined();
  });

  it('unregisters an editor removed from the DOM and clears its overlay, card and active state', async () => {
    const editor = makeGmailCompose('teh cat');
    start();
    const stopObserving = observeGmailCompose((el) => registerEditor(el));
    const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });

    expect(getOverlay(editor)).toBeDefined();
    expect(document.querySelector('.quill-suggestion-card')).not.toBeNull();

    // Gmail closes the compose by detaching its whole subtree. The controller's
    // own MutationObserver must notice and unregister the editor on its own -
    // no explicit unregisterEditor() call here.
    editor.parentElement?.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(getOverlay(editor)).toBeUndefined();
    expect(document.querySelector('.quill-suggestion-card')).toBeNull();
    expect(document.querySelector('[data-quill-overlay]')).toBeNull();

    // A late CHECK_RESULT for the removed editor cannot resurrect its state.
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });
    expect(getOverlay(editor)).toBeUndefined();
    expect(document.querySelector('.quill-suggestion-card')).toBeNull();

    // A freshly opened compose still works after the previous one was removed.
    const editor2 = makeGmailCompose('new body');
    await new Promise((resolve) => setTimeout(resolve, 0));
    editor2.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(messagesOfType('CHECK_REQUEST').some((m) => m.text === 'new body')).toBe(true);

    stopObserving();
    stop();
  });

  it('does not steal the active field from the focused compose when a second editor registers', () => {
    document.body.innerHTML =
      '<div class="ark-apa-container">' +
      '<div id="a" aria-label="Message Body" contenteditable="true">A body</div>' +
      '</div>' +
      '<div class="ark-apa-container">' +
      '<div id="b" aria-label="Message Body" contenteditable="true">B body</div>' +
      '</div>';
    const a = document.getElementById('a') as HTMLElement;
    const b = document.getElementById('b') as HTMLElement;

    // The user is typing in compose A when the page (and observers) load.
    a.focus();
    expect(document.activeElement).toBe(a);

    start();
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    expect(messagesOfType('CHECK_REQUEST')[0]).toMatchObject({ text: 'A body' });

    // The Gmail observer reports both editors. Registering the unfocused
    // editor B must not move checks/overlays/cards away from A.
    const stopObserving = observeGmailCompose((el) => registerEditor(el));

    expect(document.activeElement).toBe(a);
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    expect(messagesOfType('CHECK_REQUEST')[0]).toMatchObject({ text: 'A body' });
    expect(messagesOfType('EDITOR_TEXT')).toHaveLength(1);
    expect(messagesOfType('EDITOR_TEXT')[0]).toMatchObject({ text: 'A body' });

    const check = messagesOfType('CHECK_REQUEST')[0] as SentMessage;
    deliver({ type: 'CHECK_RESULT', requestId: check.requestId, issues: [fixableIssue()] });
    expect(getOverlay(a)).toBeDefined();
    expect(getOverlay(b)).toBeUndefined();

    stopObserving();
    stop();
  });

  it('checks again when a page clears or fills the box itself', () => {
    vi.useFakeTimers();
    try {
      const field = makeTextarea('teh message');
      start();
      field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      vi.advanceTimersByTime(2000);
      expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);

      field.value = '';
      vi.advanceTimersByTime(700);
      expect(messagesOfType('CHECK_REQUEST')).toHaveLength(2);
      expect(messagesOfType('CHECK_REQUEST')[1]).toMatchObject({ text: '' });
      expect(messagesOfType('EDITOR_TEXT').at(-1)).toMatchObject({ text: '' });

      vi.advanceTimersByTime(5000);
      expect(messagesOfType('CHECK_REQUEST')).toHaveLength(2);
    } finally {
      stop();
      vi.useRealTimers();
    }
  });

  it('checks again soon after a rich editor adds a line without an input event', async () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.innerHTML = '<p>teh plan</p>';
    document.body.appendChild(editor);
    start();
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    editor.prepend(document.createElement('p'), document.createElement('br'));

    await vi.waitFor(() => expect(messagesOfType('CHECK_REQUEST')).toHaveLength(2), {
      timeout: 400,
    });
    expect(messagesOfType('CHECK_REQUEST')[1]).toMatchObject({ text: '\nteh plan' });
  });

  it('promotes a newly registered editor that already owns focus', () => {
    const first = makeTextarea('first');
    const second = makeTextarea('second');
    start();
    first.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(1);
    expect(messagesOfType('CHECK_REQUEST')[0]).toMatchObject({ text: 'first' });

    // The browser focuses the second field before the observer registers it.
    second.focus();
    expect(document.activeElement).toBe(second);
    registerEditor(second);

    expect(messagesOfType('CHECK_REQUEST')).toHaveLength(2);
    expect(messagesOfType('CHECK_REQUEST')[1]).toMatchObject({ text: 'second' });
  });
});
