// @vitest-environment happy-dom
/**
 * Adapter geometry e2e (Site adapters lane).
 *
 * happy-dom has no layout engine, so these tests install a small, explicit
 * geometry model: a field's viewport rect is stubbed, window scroll is stubbed,
 * and a textarea's measuring mirror is given a client rect derived from the
 * position the overlay code assigned to it. That is exactly the relationship a
 * real browser provides. With that model in place, any wrong-origin arithmetic
 * shows up as an underline at the wrong coordinate.
 *
 * The fixtures are local; no live site and no network are involved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import { start, stop } from '@quill/extension/content/index';
import { buildDecorationPlan } from '@quill/extension/content/logic';
import { getOverlay, removeAllOverlays, renderPlan } from '@quill/extension/content/overlay';

const FIELD_LEFT = 200;
const FIELD_TOP = 300;
const FIELD_WIDTH = 320;
const FIELD_HEIGHT = 80;
const SCROLL_X = 60;
const SCROLL_Y = 120;
/** Simulated text offset inside the measuring mirror (padding + border). */
const MARK_X = 12;
const MARK_Y = 8;
const MARK_WIDTH = 40;
const MARK_HEIGHT = 16;

interface RectInit {
  left: number;
  top: number;
  width: number;
  height: number;
}

function fakeRect({ left, top, width, height }: RectInit): DOMRect {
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

function rectList(rects: DOMRect[]): DOMRectList {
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

let rangeRects: DOMRect[] = [];
let mirrorSeen: HTMLElement | null = null;

/**
 * Model browser geometry:
 *  - Range.getClientRects() returns the mutable `rangeRects` fixture.
 *  - Element.getClientRects() only answers for the mark inside a textarea
 *    measuring mirror, deriving its viewport rect from the mirror's assigned
 *    document position minus the window scroll - just like a real browser.
 */
function stubGeometry(): void {
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: () => rectList(rangeRects),
  });
  Object.defineProperty(Element.prototype, 'getClientRects', {
    configurable: true,
    writable: true,
    value: function (this: Element): DOMRectList {
      const parent = this.parentElement;
      if (
        this.tagName === 'SPAN' &&
        parent?.getAttribute('aria-hidden') === 'true' &&
        parent.style.position === 'absolute'
      ) {
        mirrorSeen = parent;
        const mirrorLeft = Number.parseFloat(parent.style.left) || 0;
        const mirrorTop = Number.parseFloat(parent.style.top) || 0;
        return rectList([
          fakeRect({
            left: mirrorLeft + MARK_X - SCROLL_X,
            top: mirrorTop + MARK_Y - SCROLL_Y,
            width: MARK_WIDTH,
            height: MARK_HEIGHT,
          }),
        ]);
      }
      return rectList([]);
    },
  });
}

function underlineRect(field: HTMLElement): { left: string; top: string } | null {
  const underline = getOverlay(field)?.querySelector<HTMLElement>('[data-quill-underline]');
  return underline ? { left: underline.style.left, top: underline.style.top } : null;
}

function issue(): Issue {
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

function makeTextarea(): HTMLTextAreaElement {
  const textarea = document.createElement('textarea');
  textarea.value = 'hello world';
  document.body.appendChild(textarea);
  vi.spyOn(textarea, 'getBoundingClientRect').mockReturnValue(
    fakeRect({ left: FIELD_LEFT, top: FIELD_TOP, width: FIELD_WIDTH, height: FIELD_HEIGHT }),
  );
  return textarea;
}

function makeContentEditable(): HTMLElement {
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.textContent = 'hello world';
  document.body.appendChild(editor);
  vi.spyOn(editor, 'getBoundingClientRect').mockReturnValue(
    fakeRect({ left: 0, top: 0, width: FIELD_WIDTH, height: FIELD_HEIGHT }),
  );
  return editor;
}

interface FakeVisualViewport {
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
}

const savedDescriptors = new Map<string, PropertyDescriptor | undefined>();

function saveWindowProperty(name: string): void {
  savedDescriptors.set(name, Object.getOwnPropertyDescriptor(window, name));
}

function restoreWindowProperties(): void {
  for (const [name, descriptor] of savedDescriptors) {
    if (descriptor) Object.defineProperty(window, name, descriptor);
    else Reflect.deleteProperty(window, name as keyof Window);
  }
  savedDescriptors.clear();
}

beforeEach(() => {
  document.body.innerHTML = '';
  rangeRects = [];
  mirrorSeen = null;
  saveWindowProperty('scrollX');
  saveWindowProperty('scrollY');
  saveWindowProperty('visualViewport');
  Object.defineProperty(window, 'scrollX', { configurable: true, value: SCROLL_X });
  Object.defineProperty(window, 'scrollY', { configurable: true, value: SCROLL_Y });
  Reflect.deleteProperty(window, 'visualViewport' as keyof Window);
  stubGeometry();
});

afterEach(() => {
  stop();
  removeAllOverlays();
  vi.restoreAllMocks();
  restoreWindowProperties();
});

describe('textarea underline geometry', () => {
  it('measures against the field origin, not an off-screen mirror', () => {
    const textarea = makeTextarea();

    renderPlan(textarea, buildDecorationPlan(textarea.value, [issue()]));

    // The mirror must live at the field's DOCUMENT position. The old off-screen
    // mirror (left:-9999px; top:0) put every textarea underline ~10000px away.
    expect(mirrorSeen).not.toBeNull();
    expect(mirrorSeen?.style.left).toBe(`${FIELD_LEFT + SCROLL_X}px`);
    expect(mirrorSeen?.style.top).toBe(`${FIELD_TOP + SCROLL_Y}px`);

    // mark client (260 + 12 - 60, 420 + 8 - 120) -> local (12, 8).
    expect(underlineRect(textarea)).toEqual({ left: '12px', top: '22px' });
    expect(getOverlay(textarea)?.style.pointerEvents).toBe('none');
  });

  it('keeps underlines aligned after an internal textarea scroll', () => {
    const textarea = makeTextarea();
    renderPlan(textarea, buildDecorationPlan(textarea.value, [issue()]));
    expect(underlineRect(textarea)).toEqual({ left: '12px', top: '22px' });

    // Scrolling the field moves its rendered text but not the mirror's layout;
    // the measurement subtracts the field's own scroll offsets.
    textarea.scrollTop = 25;
    textarea.scrollLeft = 4;
    renderPlan(textarea, buildDecorationPlan(textarea.value, [issue()]));

    expect(underlineRect(textarea)).toEqual({ left: '8px', top: '-3px' });
  });

  it('clips underlines to the field so scrolled-out text cannot paint over the page', () => {
    const textarea = makeTextarea();
    renderPlan(textarea, buildDecorationPlan(textarea.value, [issue()]));

    expect(getOverlay(textarea)?.style.overflow).toBe('hidden');
  });
});

describe('viewport changes', () => {
  it('re-measures on browser zoom via the visual viewport resize event', () => {
    const editor = makeContentEditable();
    const vv: FakeVisualViewport = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });

    rangeRects = [fakeRect({ left: 30, top: 20, width: 40, height: 14 })];
    renderPlan(editor, buildDecorationPlan(editor.textContent ?? '', [issue()]));
    expect(underlineRect(editor)).toEqual({ left: '30px', top: '32px' });

    start();
    const zoomHandler = vv.addEventListener.mock.calls.find((call) => call[0] === 'resize')?.[1] as
      ((event: Event) => void) | undefined;
    expect(zoomHandler).toBeTypeOf('function');

    // Zoom reflows the text to a new viewport rect.
    rangeRects = [fakeRect({ left: 85, top: 64, width: 40, height: 14 })];
    zoomHandler?.(new Event('resize'));

    expect(underlineRect(editor)).toEqual({ left: '85px', top: '76px' });
    stop();
  });

  it('re-measures on a plain window resize and on internal field scroll', () => {
    const editor = makeContentEditable();
    rangeRects = [fakeRect({ left: 30, top: 20, width: 40, height: 14 })];
    renderPlan(editor, buildDecorationPlan(editor.textContent ?? '', [issue()]));
    start();

    rangeRects = [fakeRect({ left: 55, top: 40, width: 40, height: 14 })];
    window.dispatchEvent(new Event('resize'));
    expect(underlineRect(editor)).toEqual({ left: '55px', top: '52px' });

    rangeRects = [fakeRect({ left: 70, top: 90, width: 40, height: 14 })];
    editor.dispatchEvent(new Event('scroll'));
    expect(underlineRect(editor)).toEqual({ left: '70px', top: '102px' });
    stop();
  });
});
