/**
 * Detection of editable fields the content script should decorate.
 *
 * Recognises:
 *  - `<textarea>` elements
 *  - any `[contenteditable]` element that is not explicitly `false`
 *  - Gmail's compose editor (`.ark-apa-container`)
 *
 * No model / engine imports; only DOM inspection.
 */

import { readDomText } from './fieldText';

export const GMAIL_EDITOR_SELECTOR = '.ark-apa-container';
const CONTENTEDITABLE_SELECTOR = '[contenteditable]';
const FIELD_SELECTORS = ['textarea', CONTENTEDITABLE_SELECTOR, GMAIL_EDITOR_SELECTOR].join(', ');

/** True when the element is Gmail's compose container. */
export function isGmailEditor(el: Element): boolean {
  return el.matches(GMAIL_EDITOR_SELECTOR);
}

/** True while the page lets nobody edit the field: read-only, or disabled as it sends. */
export function isLocked(field: Element): boolean {
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    return field.readOnly || field.matches(':disabled');
  }
  return field.getAttribute('contenteditable')?.trim().toLowerCase() === 'false';
}

/**
 * True when the element itself is an editable field (not its ancestors).
 * `contenteditable="false"` and `contenteditable="inherit"` do not qualify.
 */
export function isEditableField(el: Element | null | undefined): boolean {
  if (!el) return false;
  if (isLocked(el)) return false;
  if (isGmailEditor(el)) return true;

  if (el.matches('textarea')) return true;

  if (el.matches(CONTENTEDITABLE_SELECTOR)) {
    const value = el.getAttribute('contenteditable');
    if (value !== null && value.toLowerCase() !== 'inherit') return true;
  }
  return false;
}

/**
 * Walk up from an event target to the nearest editable field. Returns null if
 * the target is not inside (or is not itself) an editable field.
 */
export function findEditableField(target: EventTarget | null): HTMLElement | null {
  let node: Node | null = target instanceof Node ? target : null;
  while (node) {
    if (node instanceof Element && isEditableField(node)) return node as HTMLElement;
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
  }
  return null;
}

/** What an event really happened to, also inside a web component. */
export function eventTarget(event: Event): EventTarget | null {
  return event.composedPath()[0] ?? event.target;
}

/** The focused element, also inside web components. */
export function focusedElement(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** The selection a field lives in: a web component has its own. */
export function selectionAround(field: Element): Selection | null {
  // Chromium puts getSelection() on shadow roots; the DOM types leave it out.
  const root = field.getRootNode() as { getSelection?: () => Selection | null };
  return root.getSelection?.() ?? field.ownerDocument.getSelection();
}

/** Find every editable field within a root (defaults to the whole document). */
export function findEditableFields(root: ParentNode = document): HTMLElement[] {
  const found: HTMLElement[] = [];
  const nodes = root.querySelectorAll(FIELD_SELECTORS);
  nodes.forEach((el) => {
    if (isEditableField(el)) found.push(el as HTMLElement);
  });
  return found;
}

/** Read the current editable text from a field without mutating it. */
export function readFieldText(field: HTMLElement): string {
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    return field.value;
  }
  return readDomText(field).text;
}
