// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { Issue } from '@quill/core';
import { getOverlay, requestCheck, start, stop } from './index';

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

function stubClientRects(): void {
  const rect = {
    left: 5,
    top: 2,
    width: 30,
    height: 14,
    right: 35,
    bottom: 16,
    x: 5,
    y: 2,
    toJSON: () => ({}),
  } as DOMRect;
  const rectList = {
    length: 1,
    0: rect,
    item: (index: number) => (index === 0 ? rect : null),
    [Symbol.iterator]: function* () {
      yield rect;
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

/** Focus a field and cache a checked fixable issue for it. */
function focusAndCache(field: HTMLElement): void {
  start();
  field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  const check = sendMessage.mock.calls[0]?.[0] as SentMessage;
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

    expect(sendMessage).toHaveBeenCalledTimes(1);
    const message = sendMessage.mock.calls[0]?.[0] as SentMessage;
    expect(message).toMatchObject({ type: 'CHECK_REQUEST', text: 'hello' });
    expect(typeof message.requestId).toBe('string');
    expect(Object.keys(message).sort()).toEqual(['requestId', 'text', 'type']);
  });

  it('underlines issues from a CHECK_RESULT with a non-interactive overlay', () => {
    const textarea = makeTextarea();
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = sendMessage.mock.calls[0]?.[0] as SentMessage;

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
    expect(sendMessage).toHaveBeenCalledTimes(1);

    stop();
    expect(listeners).toHaveLength(0);
    expect(getOverlay(textarea)).toBeUndefined();
    expect(document.querySelector('[data-quill-overlay]')).toBeNull();

    // After stop, events no longer trigger checks.
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(() => stop()).not.toThrow();
  });

  it('debounces input checks for the active field', () => {
    vi.useFakeTimers();
    try {
      const textarea = makeTextarea();
      start();
      textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      expect(sendMessage).toHaveBeenCalledTimes(1);

      textarea.value = 'new text';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      expect(sendMessage).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(120);
      expect(sendMessage).toHaveBeenCalledTimes(2);
      expect((sendMessage.mock.calls[1]?.[0] as SentMessage).text).toBe('new text');
    } finally {
      vi.useRealTimers();
    }
  });

  it('mounts a suggestion card for the first issue and removes it on stop()', () => {
    const textarea = makeTextarea('teh cat');
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = sendMessage.mock.calls[0]?.[0] as SentMessage;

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
    const first = sendMessage.mock.calls[0]?.[0] as SentMessage;

    const deliverResult = (requestId: string | undefined): void => {
      listeners.forEach((listener) =>
        listener({ type: 'CHECK_RESULT', requestId, issues: [fixableIssue()] }),
      );
    };

    deliverResult(first.requestId);
    expect(document.querySelectorAll('.quill-suggestion-card')).toHaveLength(1);

    requestCheck(textarea);
    const second = sendMessage.mock.calls[1]?.[0] as SentMessage;
    deliverResult(second.requestId);
    expect(document.querySelectorAll('.quill-suggestion-card')).toHaveLength(1);
  });

  it('does not show a card for a CHECK_RESULT with no issues', () => {
    const textarea = makeTextarea();
    start();
    textarea.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    const request = sendMessage.mock.calls[0]?.[0] as SentMessage;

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
});
