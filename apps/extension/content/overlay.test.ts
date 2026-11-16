// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import { buildDecorationPlan } from './logic';
import { getOverlay, removeAllOverlays, removeOverlay, renderPlan } from './overlay';

function makeIssue(overrides: Partial<Issue> = {}): Issue {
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
    ...overrides,
  };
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

function fakeRectList(rects: DOMRect[]): DOMRectList {
  const indexed: Record<string, DOMRect> = {};
  rects.forEach((rect, index) => {
    indexed[String(index)] = rect;
  });
  return {
    length: rects.length,
    item: (index: number) => rects[index] ?? null,
    ...indexed,
    [Symbol.iterator]: function* () {
      yield* rects;
    },
  } as unknown as DOMRectList;
}

function stubClientRects(rects: DOMRect[]): void {
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: () => fakeRectList(rects),
  });
  Object.defineProperty(Element.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: () => fakeRectList(rects),
  });
}

describe('underline overlay', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    stubClientRects([fakeRect(110, 205, 40, 14)]);
  });

  it('creates a non-interactive overlay for a contenteditable field', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.textContent = 'hello world';
    document.body.appendChild(editor);
    vi.spyOn(editor, 'getBoundingClientRect').mockReturnValue(fakeRect(100, 200, 300, 40));

    renderPlan(editor, buildDecorationPlan('hello world', [makeIssue()]));

    const overlay = getOverlay(editor);
    expect(overlay).toBeDefined();
    expect(overlay?.isConnected).toBe(true);
    expect(overlay?.getAttribute('data-quill-overlay')).toBe('');
    expect(overlay?.style.pointerEvents).toBe('none');
    expect(overlay?.style.position).toBe('absolute');
    expect(overlay?.querySelectorAll('[data-quill-underline]')).toHaveLength(1);
  });

  it('underlines a textarea without changing its value', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'hello world';
    document.body.appendChild(textarea);
    vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue(fakeRect(10, 20, 200, 60));

    renderPlan(textarea, buildDecorationPlan('hello world', [makeIssue()]));

    const overlay = getOverlay(textarea);
    expect(overlay?.style.pointerEvents).toBe('none');
    expect(overlay?.querySelectorAll('[data-quill-underline]')).toHaveLength(1);
    expect(textarea.value).toBe('hello world');
    expect(document.body.contains(document.querySelector('[aria-hidden="true"]'))).toBe(false);
  });

  it('never mutates a contenteditable text node', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.textContent = 'keep my text';
    document.body.appendChild(editor);

    renderPlan(editor, buildDecorationPlan(editor.textContent ?? '', [makeIssue({ end: 4 })]));

    expect(editor.textContent).toBe('keep my text');
  });

  it('removes a single overlay and all overlays', () => {
    const a = document.createElement('textarea');
    const b = document.createElement('textarea');
    document.body.append(a, b);

    renderPlan(a, buildDecorationPlan('', []));
    renderPlan(b, buildDecorationPlan('', []));
    expect(getOverlay(a)).toBeDefined();
    expect(getOverlay(b)).toBeDefined();

    removeOverlay(a);
    expect(getOverlay(a)).toBeUndefined();

    removeAllOverlays();
    expect(getOverlay(b)).toBeUndefined();
    expect(document.querySelector('[data-quill-overlay]')).toBeNull();
  });
});
