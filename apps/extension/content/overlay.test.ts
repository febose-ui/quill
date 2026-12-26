// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import { buildDecorationPlan } from './logic';
import { getOverlay, redrawAll, removeAllOverlays, removeOverlay, renderPlan } from './overlay';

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

  it('measures a long textarea in one layout, however many issues it has', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'hello '.repeat(200);
    document.body.appendChild(textarea);
    const issues = Array.from({ length: 200 }, (_, i) =>
      makeIssue({ start: i * 6, end: i * 6 + 5 }),
    );
    const mirrors = vi.spyOn(document.documentElement, 'appendChild');

    renderPlan(textarea, buildDecorationPlan(textarea.value, issues));

    expect(getOverlay(textarea)?.querySelectorAll('[data-quill-underline]')).toHaveLength(200);
    // One to place the first word, one for all of them.
    expect(mirrors.mock.calls.length).toBeLessThanOrEqual(3);
    mirrors.mockRestore();
  });

  it('reads a long rich editor once, however many issues it has', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.innerHTML = '<p>hello</p>'.repeat(200);
    document.body.appendChild(editor);
    const text = Array(200).fill('hello').join('\n');
    const issues = Array.from({ length: 200 }, (_, i) =>
      makeIssue({ start: i * 6, end: i * 6 + 5 }),
    );
    let reads = 0;
    Object.defineProperty(editor.firstChild?.firstChild, 'data', {
      get: () => {
        reads += 1;
        return 'hello';
      },
    });

    renderPlan(editor, buildDecorationPlan(text, issues));

    expect(getOverlay(editor)?.querySelectorAll('[data-quill-underline]')).toHaveLength(200);
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThan(20);
  });

  it('underlines overlapping issues in a textarea, each over its own words', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'hello world again';
    document.body.appendChild(textarea);
    const marked: string[] = [];
    Object.defineProperty(Element.prototype, 'getClientRects', {
      configurable: true,
      writable: true,
      value(this: Element) {
        marked.push(this.textContent ?? '');
        return fakeRectList([fakeRect(110, 205, (this.textContent ?? '').length, 14)]);
      },
    });

    renderPlan(
      textarea,
      buildDecorationPlan(textarea.value, [
        makeIssue({ start: 0, end: 11 }),
        makeIssue({ start: 6, end: 17, ruleId: 'other' }),
        makeIssue({ start: 12, end: 17 }),
      ]),
    );

    const widths = Array.from(
      getOverlay(textarea)?.querySelectorAll<HTMLElement>('[data-quill-underline]') ?? [],
      (el) => el.style.width,
    );
    expect(widths).toEqual(['11px', '11px', '5px']);
    expect(marked).toContain('world again');
  });

  it('offsets textarea underline rects by the field scroll position', () => {
    const textarea = document.createElement('textarea');
    textarea.value = 'hello world';
    document.body.appendChild(textarea);
    vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue(fakeRect(100, 200, 300, 40));
    textarea.scrollLeft = 7;
    textarea.scrollTop = 30;
    stubClientRects([fakeRect(110, 245, 40, 14)]);

    renderPlan(textarea, buildDecorationPlan('hello world', [makeIssue()]));

    const underline = getOverlay(textarea)?.querySelector('[data-quill-underline]') as HTMLElement;
    // local left = 110 - 100 - 7 = 3; local top = 245 - 200 - 30 = 15
    expect(underline.style.left).toBe('3px');
    expect(underline.style.top).toBe('27px'); // 15 + 14 - 2 (underline height)
    // Nothing about the user's text is changed by scrolling/measuring.
    expect(textarea.value).toBe('hello world');
  });

  it('never mutates a contenteditable text node', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.textContent = 'keep my text';
    document.body.appendChild(editor);

    renderPlan(editor, buildDecorationPlan(editor.textContent ?? '', [makeIssue({ end: 4 })]));

    expect(editor.textContent).toBe('keep my text');
  });

  it('re-measures every stored plan when redrawAll runs', () => {
    const a = document.createElement('div');
    a.setAttribute('contenteditable', 'true');
    a.textContent = 'hello world';
    const b = document.createElement('div');
    b.setAttribute('contenteditable', 'true');
    b.textContent = 'hello world';
    document.body.append(a, b);

    renderPlan(a, buildDecorationPlan('hello world', [makeIssue()]));
    renderPlan(b, buildDecorationPlan('hello world', [makeIssue()]));

    stubClientRects([fakeRect(210, 305, 40, 14)]);
    redrawAll();

    for (const field of [a, b]) {
      const underline = getOverlay(field)?.querySelector('[data-quill-underline]') as HTMLElement;
      expect(underline.style.left).toBe('210px');
      expect(underline.style.top).toBe('317px'); // 305 + 14 - 2
    }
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
