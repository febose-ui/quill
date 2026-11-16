/**
 * Gmail compose detection.
 *
 * Detection deliberately relies only on public, stable DOM signals:
 *   - the `Message Body` aria-label on the compose body `<div>`;
 *   - the `ark-apa-container` wrapper class used by Gmail's compose UI;
 *   - a `contenteditable` element that lives inside one of those containers
 *     (or inside a Gmail mail host).
 *
 * No private Gmail API, global helper, or out-of-folder selector is used.
 * This module contains pure DOM queries only - no network access and no
 * model/AI code.
 */

const MESSAGE_BODY_LABEL = 'message body';
const COMPOSE_CONTAINER_CLASS = 'ark-apa-container';

/**
 * Candidate selector shared with the observer. It intentionally combines the
 * two stable compose markers with generic contenteditable elements so that the
 * observer can discover editors as Gmail swaps them into the DOM.
 */
export const COMPOSE_CANDIDATE_SELECTOR =
  'div[aria-label="Message Body"], .ark-apa-container, [contenteditable]';

/** True when `el` is user-editable, based on the contenteditable attribute. */
export function isEditable(el: Element): boolean {
  let browserEditable = false;
  if (el instanceof HTMLElement) {
    browserEditable = el.isContentEditable === true;
  }
  if (browserEditable) return true;

  const attr = el.getAttribute('contenteditable');
  if (attr === null) return false;
  const value = attr.trim().toLowerCase();
  return value !== 'false' && value !== 'inherit';
}

/** True when `el` is itself one of the two known compose markers. */
function isComposeMarker(el: Element): boolean {
  if (
    el.localName === 'div' &&
    (el.getAttribute('aria-label') ?? '').trim().toLowerCase() === MESSAGE_BODY_LABEL
  ) {
    return true;
  }
  return el.classList.contains(COMPOSE_CONTAINER_CLASS);
}

/** Guarded access to the current hostname (a weak contextual signal only). */
function currentHostname(): string {
  try {
    return globalThis.location?.hostname.toLowerCase() ?? '';
  } catch {
    return '';
  }
}

function isGmailHost(): boolean {
  const host = currentHostname();
  return host === 'mail.google.com' || host.endsWith('.mail.google.com');
}

function hasComposeAncestor(el: Element): boolean {
  let parent = el.parentElement;
  while (parent) {
    if (isComposeMarker(parent)) return true;
    parent = parent.parentElement;
  }
  return false;
}

/**
 * Whether `el` is a Gmail compose editor we can hand to the generic underline
 * layer. Returns false for non-elements and for ordinary contenteditables that
 * have no Gmail compose context.
 */
export function isGmailCompose(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (isComposeMarker(el)) return true;
  if (isEditable(el)) {
    return hasComposeAncestor(el) || isGmailHost();
  }
  return false;
}

/**
 * Find the compose editor elements inside `root`, preferring the actual
 * editable node over a non-editable wrapper such as `.ark-apa-container`.
 */
export function findComposeEditors(root: ParentNode = document): HTMLElement[] {
  const candidates: HTMLElement[] = Array.from(
    root.querySelectorAll<HTMLElement>(COMPOSE_CANDIDATE_SELECTOR),
  );
  if (root instanceof HTMLElement && isGmailCompose(root)) {
    candidates.unshift(root);
  }

  const matched = candidates.filter(isGmailCompose);
  const result: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();

  for (const el of matched) {
    if (seen.has(el)) continue;
    if (!isEditable(el) && matched.some((other) => isEditable(other) && el.contains(other))) {
      continue;
    }
    seen.add(el);
    result.push(el);
  }

  return result;
}
