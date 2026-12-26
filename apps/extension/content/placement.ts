/**
 * Where Quill's own elements go in the page, and whether a field can be seen.
 *
 * Underlines and cards are absolutely positioned in document coordinates, so
 * their parent must not shift them. Inside a modal dialog, a popover or a
 * full-screen element they have to live in that element: the browser draws it
 * above every z-index and blocks clicks on anything outside it.
 */
import { isLocked } from './fields';

const matches = (el: Element, selector: string): boolean => {
  try {
    return el.matches(selector);
  } catch {
    return false; // a browser without this pseudo-class
  }
};

/** The element around `el`, stepping out of web components and into the slot it is drawn in. */
function parentOf(el: Element): HTMLElement | null {
  const root = el.getRootNode();
  const host = root instanceof ShadowRoot ? root.host : null;
  return (el.assignedSlot ?? el.parentElement ?? host) as HTMLElement | null;
}

function topLayerAround(field: HTMLElement): HTMLElement | null {
  const root = document.documentElement;
  for (let n = parentOf(field); n && n !== root; n = parentOf(n)) {
    if (matches(n, ':modal') || matches(n, ':popover-open')) return n;
  }
  return null;
}

/** True when `<body>` would offset or scale its absolutely positioned children. */
function bodyShiftsChildren(): boolean {
  const style = getComputedStyle(document.body);
  return (
    (style.position !== '' && style.position !== 'static') ||
    (!!style.transform && style.transform !== 'none') ||
    (!!style.zoom && Number(style.zoom) !== 1)
  );
}

function homeFor(field: HTMLElement): HTMLElement {
  return topLayerAround(field) ?? (bodyShiftsChildren() ? document.documentElement : document.body);
}

/** Move `el` again if the page changed what it has to live in, or `reopened` its dialog. */
export function keepOver(el: HTMLElement, field: HTMLElement, reopened: boolean): void {
  if (reopened || el.parentNode !== homeFor(field)) mountOver(el, field);
}

/**
 * Put `el` where it can be drawn over `field` at document coordinates. Popovers
 * are stretched to the window by default, so callers set the edges they leave open.
 */
export function mountOver(el: HTMLElement, field: HTMLElement): void {
  const top = topLayerAround(field);
  el.removeAttribute('popover');
  homeFor(field).appendChild(el);
  if (top && typeof el.showPopover === 'function') {
    // A popover is drawn above the dialog and is not cut off at its edge.
    el.style.margin = '0';
    el.setAttribute('popover', 'manual');
    el.showPopover();
  }
}

/** False when the page hides the field or lets nobody edit it. */
export function isShown(field: HTMLElement): boolean {
  if (isLocked(field)) return false;
  if (typeof field.checkVisibility !== 'function') return true;
  return field.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
}

/** How far each edge of the field (top, right, bottom, left) is cut off by scroll containers. */
export function clippedEdges(field: HTMLElement): [number, number, number, number] {
  const rect = field.getBoundingClientRect();
  let { left, top } = rect;
  let right = rect.left + rect.width;
  let bottom = rect.top + rect.height;
  const root = document.documentElement;
  for (let n = parentOf(field); n && n !== document.body && n !== root; n = parentOf(n)) {
    const { overflowX, overflowY } = getComputedStyle(n);
    if ((overflowX || 'visible') === 'visible' && (overflowY || 'visible') === 'visible') continue;
    const box = n.getBoundingClientRect();
    left = Math.max(left, box.left + n.clientLeft);
    top = Math.max(top, box.top + n.clientTop);
    right = Math.min(right, box.left + n.clientLeft + n.clientWidth);
    bottom = Math.min(bottom, box.top + n.clientTop + n.clientHeight);
  }
  const cut = (value: number): number => Math.max(0, value);
  return [
    cut(top - rect.top),
    cut(rect.left + rect.width - right),
    cut(rect.top + rect.height - bottom),
    cut(left - rect.left),
  ];
}
