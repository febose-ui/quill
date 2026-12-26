/**
 * Overlay rendering. Underlines are absolutely positioned <div>s drawn in a
 * separate layer that sits on top of the editor. The user's text nodes and
 * `<textarea>.value` are NEVER modified.
 */

import type { Category } from '@quill/core';
import { readDomText, textPointAt } from './fieldText';
import type { Decoration, DecorationPlan, DecorationRange } from './logic';
import { clippedEdges, isShown, keepOver, mountOver } from './placement';

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const overlayByField = new Map<HTMLElement, HTMLElement>();
const planByField = new Map<HTMLElement, DecorationPlan>();
/** What the last drawing of a field depended on; see refreshMoved(). */
const layoutByField = new Map<HTMLElement, string>();

const UNDERLINE_HEIGHT = 2;

const CATEGORY_COLORS: Record<Category, string> = {
  spelling: '#d93025',
  grammar: '#a50e0e',
  style: '#8e24aa',
  punctuation: '#e37400',
  capitalization: '#1a73e8',
  readability: '#0f9d58',
};

function colorFor(category: Category): string {
  return CATEGORY_COLORS[category] ?? '#d93025';
}

/** Create (or reuse) the overlay element for a field and attach it to the DOM. */
function getOrCreateOverlay(field: HTMLElement): HTMLElement {
  const existing = overlayByField.get(field);
  if (existing && existing.isConnected) {
    // A dialog that opened again is drawn above an overlay from last time.
    keepOver(existing, field, existing.style.display === 'none' && isShown(field));
    positionOverlay(existing, field);
    return existing;
  }

  const overlay = document.createElement('div');
  overlay.setAttribute('data-quill-overlay', '');
  overlay.style.position = 'absolute';
  overlay.style.pointerEvents = 'none';
  overlay.style.top = '0';
  overlay.style.left = '0';
  overlay.style.right = 'auto';
  overlay.style.bottom = 'auto';
  overlay.style.zIndex = '2147483647';
  overlay.style.background = 'transparent';
  // Underlines for text scrolled out of a long field must not paint over the
  // rest of the page. Measurement still re-runs on every viewport change; this
  // clip is the final safety net for partially visible lines.
  overlay.style.overflow = 'hidden';
  overlay.style.border = '0';
  overlay.style.padding = '0';

  positionOverlay(overlay, field);
  mountOver(overlay, field);
  overlayByField.set(field, overlay);
  return overlay;
}

/** Align an overlay to the field's viewport rect, converted to page coords. */
export function positionOverlay(overlay: HTMLElement, field: HTMLElement): void {
  const rect = field.getBoundingClientRect();
  overlay.style.left = `${rect.left + window.scrollX}px`;
  overlay.style.top = `${rect.top + window.scrollY}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  overlay.style.display = isShown(field) ? 'block' : 'none';
  const cut = clippedEdges(field);
  overlay.style.clipPath = cut.some((edge) => edge > 0)
    ? `inset(${cut.map((edge) => `${edge}px`).join(' ')})`
    : '';
}

/** Reposition every live overlay (e.g. after scroll or resize). */
export function repositionAll(): void {
  overlayByField.forEach((_overlay, field) => getOrCreateOverlay(field));
}

/** Exposed for tests / diagnostics: get a field's overlay, if any. */
export function getOverlay(field: HTMLElement): HTMLElement | undefined {
  return overlayByField.get(field);
}

function createUnderline(decoration: Decoration, rect: Rect): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-quill-underline', decoration.issue.ruleId);
  el.style.position = 'absolute';
  el.style.pointerEvents = 'none';
  el.style.left = `${rect.left}px`;
  el.style.top = `${rect.top + rect.height - UNDERLINE_HEIGHT}px`;
  el.style.width = `${rect.width}px`;
  el.style.height = `${UNDERLINE_HEIGHT}px`;
  el.style.background = colorFor(decoration.issue.category);
  el.style.borderRadius = '1px';
  return el;
}

function toLocalRect(client: DOMRectReadOnly, fieldRect: DOMRect, scrollX = 0, scrollY = 0): Rect {
  return {
    left: client.left - fieldRect.left - scrollX,
    top: client.top - fieldRect.top - scrollY,
    width: client.width,
    height: client.height,
  };
}

function hasSize(rect: DOMRectReadOnly): boolean {
  return rect.width !== 0 || rect.height !== 0;
}

/** Measure issues inside a contenteditable, reading its text once for all of them. */
function measureContentEditable(field: HTMLElement, ranges: DecorationRange[]): Rect[][] {
  const content = readDomText(field);
  const fieldRect = field.getBoundingClientRect();
  return ranges.map((range) => {
    const start = textPointAt(content, range.start);
    const end = textPointAt(content, range.end);
    if (!start || !end) return [];
    const domRange = document.createRange();
    try {
      domRange.setStart(start.node, start.offset);
      domRange.setEnd(end.node, end.offset);
    } catch {
      return [];
    }
    return Array.from(domRange.getClientRects())
      .filter(hasSize)
      .map((rect) => toLocalRect(rect, fieldRect));
  });
}

/** Measure issues inside a <textarea> or <input> using one hidden mirror element for all of them. */
function measureTextControl(
  field: HTMLTextAreaElement | HTMLInputElement,
  ranges: DecorationRange[],
): Rect[][] {
  const value = field.value;
  const computed = window.getComputedStyle(field);
  const fieldRect = field.getBoundingClientRect();
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.style.position = 'absolute';
  // The mirror's layout origin must coincide with the field's document origin:
  // toLocalRect() subtracts the field's viewport rect from the mark's client
  // rect, which only yields field-local coordinates when both share an origin.
  // An off-screen mirror (left:-9999px) made every textarea underline drift by
  // ~10000px plus the field's document-y.
  mirror.style.left = `${fieldRect.left + window.scrollX}px`;
  mirror.style.top = `${fieldRect.top + window.scrollY}px`;
  mirror.style.visibility = 'hidden';
  mirror.style.boxSizing = 'border-box';
  // clientWidth leaves out the borders and the scrollbar; only the left and top
  // borders move the text.
  const borderLeft = Number.parseFloat(computed.borderLeftWidth) || 0;
  mirror.style.width = `${(field.clientWidth || field.offsetWidth || 300) + borderLeft}px`;
  mirror.style.fontFamily = computed.fontFamily;
  mirror.style.fontSize = computed.fontSize;
  mirror.style.fontWeight = computed.fontWeight;
  mirror.style.lineHeight = computed.lineHeight;
  mirror.style.letterSpacing = computed.letterSpacing;
  mirror.style.paddingTop = computed.paddingTop;
  mirror.style.paddingRight = computed.paddingRight;
  mirror.style.paddingBottom = computed.paddingBottom;
  mirror.style.paddingLeft = computed.paddingLeft;
  mirror.style.borderStyle = 'solid';
  mirror.style.borderWidth = '0';
  mirror.style.borderTopWidth = computed.borderTopWidth;
  mirror.style.borderLeftWidth = `${borderLeft}px`;
  mirror.style.margin = '0';
  mirror.style.fontStyle = computed.fontStyle;
  mirror.style.wordSpacing = computed.wordSpacing;
  mirror.style.textAlign = computed.textAlign;
  mirror.style.textIndent = computed.textIndent;
  mirror.style.textTransform = computed.textTransform;
  mirror.style.direction = computed.direction;
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.overflowWrap = 'break-word';
  mirror.style.tabSize = computed.tabSize;

  let line = mirror;
  if (field instanceof HTMLInputElement) {
    // An input draws one line that never wraps, in the middle of its height.
    const borderTop = Number.parseFloat(computed.borderTopWidth) || 0;
    mirror.style.height = `${field.clientHeight + borderTop}px`;
    mirror.style.display = 'flex';
    mirror.style.alignItems = 'center';
    line = document.createElement('div');
    line.style.flex = 'none';
    line.style.minWidth = '100%';
    line.style.whiteSpace = 'pre';
    mirror.append(line);
  }

  // Marks cannot overlap, so a range that starts inside the one before it is
  // left for another mirror.
  const marks = new Map<DecorationRange, HTMLElement>();
  const overlapping: DecorationRange[] = [];
  let end = 0;
  for (const range of ranges) {
    if (range.start < end) {
      overlapping.push(range);
      continue;
    }
    const mark = document.createElement('span');
    mark.textContent = value.slice(range.start, range.end) || '\u200b';
    line.append(value.slice(end, range.start), mark);
    marks.set(range, mark);
    end = range.end;
  }
  line.append(value.slice(end));

  // Not in <body>, which may be positioned and would shift the mirror.
  document.documentElement.appendChild(mirror);
  // The mirror renders the *whole* value from its top, but a scrolled textarea
  // shows only a slice of that layout. Shift the measured rect by the field's
  // internal scroll so underlines follow the visible text. (contenteditable
  // ranges already reflect internal scroll, so they need no such offset.)
  const scrollX = field.scrollLeft;
  const scrollY = field.scrollTop;
  // The mirror is laid out unscaled; the field may be zoomed or transformed.
  const scaleX = field.offsetWidth ? fieldRect.width / field.offsetWidth : 1;
  const scaleY = field.offsetHeight ? fieldRect.height / field.offsetHeight : 1;
  const rects = new Map<DecorationRange, Rect[]>();
  for (const [range, mark] of marks) {
    const drawn = Array.from(mark.getClientRects()).filter(hasSize);
    rects.set(
      range,
      drawn.map((client) => {
        const local = toLocalRect(client, fieldRect, scrollX, scrollY);
        return {
          left: local.left * scaleX,
          top: local.top * scaleY,
          width: local.width * scaleX,
          height: local.height * scaleY,
        };
      }),
    );
  }
  mirror.remove();
  if (overlapping.length > 0) {
    measureTextControl(field, overlapping).forEach((found, i) => {
      rects.set(overlapping[i] as DecorationRange, found);
    });
  }
  return ranges.map((range) => rects.get(range) ?? []);
}

/** The rects of each decoration, in the field's own coordinates. */
function measureDecorations(field: HTMLElement, decorations: Decoration[]): Rect[][] {
  const ranges = decorations.map((decoration) => decoration.range);
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    return measureTextControl(field, ranges);
  }
  return measureContentEditable(field, ranges);
}

/** Everything a drawing depends on, as text: where the field is, how it looks and where its first underlined word is. */
function layoutKey(field: HTMLElement, plan: DecorationPlan): string {
  const shown = isShown(field);
  if (!shown) return 'hidden';
  const rect = field.getBoundingClientRect();
  const style = getComputedStyle(field);
  const word = measureDecorations(field, plan.decorations.slice(0, 1)).flat();
  return JSON.stringify([
    [rect.left + window.scrollX, rect.top + window.scrollY, rect.width, rect.height],
    clippedEdges(field),
    [style.font, style.letterSpacing, style.wordSpacing, style.textAlign, style.direction],
    [style.padding, style.lineHeight, style.textIndent, style.textTransform],
    word.map((r) => [r.left, r.top, r.width, r.height]),
  ]);
}

/**
 * Redraw fields whose page moved, restyled, revealed or hid them. Nothing
 * announces those changes, so the controller calls this on a timer.
 */
export function refreshMoved(): void {
  for (const [field, plan] of Array.from(planByField)) {
    if (layoutKey(field, plan) !== layoutByField.get(field)) renderPlan(field, plan);
  }
}

/**
 * Draw (or redraw) the underline overlay for `field` from a plan.
 * This only touches the separate overlay layer, never the user's text.
 */
export function renderPlan(field: HTMLElement, plan: DecorationPlan): void {
  planByField.set(field, plan);
  const overlay = getOrCreateOverlay(field);
  overlay.replaceChildren();
  layoutByField.set(field, layoutKey(field, plan));
  if (overlay.style.display === 'none') return;

  const measured = measureDecorations(field, plan.decorations);
  const underlines = plan.decorations.flatMap((decoration, i) =>
    (measured[i] ?? []).map((rect) => createUnderline(decoration, rect)),
  );
  overlay.append(...underlines);
}

/** Remove one field's overlay and forget its stored plan. */
export function removeOverlay(field: HTMLElement): void {
  const overlay = overlayByField.get(field);
  if (overlay && overlay.isConnected) overlay.remove();
  overlayByField.delete(field);
  layoutByField.delete(field);
  planByField.delete(field);
}

/** Remove every overlay (used by stop()). */
export function removeAllOverlays(): void {
  overlayByField.forEach((overlay) => {
    if (overlay.isConnected) overlay.remove();
  });
  overlayByField.clear();
  layoutByField.clear();
  planByField.clear();
}

/** Re-render the last plan for a field (e.g. after layout changes). */
export function redraw(field: HTMLElement): void {
  const plan = planByField.get(field);
  if (plan) renderPlan(field, plan);
}

/**
 * Re-render every stored plan so underline rects are re-measured against the
 * current layout. Used after viewport changes (resize/reflow) and internal
 * field scroll, where moving the overlay container alone leaves the absolutely
 * positioned underline children at stale coordinates.
 */
export function redrawAll(): void {
  for (const field of Array.from(planByField.keys())) {
    redraw(field);
  }
}
