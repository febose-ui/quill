/**
 * Gmail compose detection.
 *
 * Detection deliberately relies only on public, stable DOM signals:
 *   - the `Message Body` aria-label on the compose body `<div>`;
 *   - the `ark-apa-container` wrapper class used by Gmail's compose UI;
 *   - a `contenteditable` element that lives inside one of those containers,
 *     or that carries the multiline textbox role used by the Gmail body.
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

/** True when `el` carries the `Message Body` label itself. */
function hasMessageBodyLabel(el: Element): boolean {
  return (
    el.localName === 'div' &&
    (el.getAttribute('aria-label') ?? '').trim().toLowerCase() === MESSAGE_BODY_LABEL
  );
}

/** The nearest compose marker ancestor of `el`, if any. */
function nearestComposeContainer(el: Element): Element | null {
  let parent = el.parentElement;
  while (parent) {
    if (isComposeMarker(parent)) return parent;
    parent = parent.parentElement;
  }
  return null;
}

/**
 * A strong body signal: the `Message Body` label on the editor or an ancestor,
 * or Gmail's multiline textbox role. Used to tell the real compose body apart
 * from recipient chips and other editables that share a compose container.
 */
function isBodyEditorSignal(el: HTMLElement): boolean {
  if (hasMessageBodyLabel(el)) return true;
  if (el.matches('[role="textbox"][aria-multiline="true"]')) return true;
  let parent = el.parentElement;
  while (parent) {
    if (hasMessageBodyLabel(parent)) return true;
    parent = parent.parentElement;
  }
  return false;
}

function hasComposeAncestor(el: Element): boolean {
  return nearestComposeContainer(el) !== null;
}

/**
 * Whether `el` is a Gmail compose editor we can hand to the generic underline
 * layer. Returns false for non-elements and for ordinary contenteditables that
 * have no Gmail compose context.
 *
 * Crucially, being on a Gmail host is NOT sufficient: a host alone would make
 * every contenteditable on the page (recipient chips, Chat/Keep panes, quick
 * widgets) look like a compose body. A real editor must carry a compose-context
 * signal - the `Message Body` label or `ark-apa-container` marker (on itself or
 * an ancestor), or the multiline textbox role that Gmail uses for the body.
 */
export function isGmailCompose(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (isComposeMarker(el)) return true;
  if (!isEditable(el)) return false;
  if (hasComposeAncestor(el)) return true;
  // The host is only a weak hint: it permits the strong multiline-body role,
  // but never a bare contenteditable.
  return isGmailHost() && el.matches('[role="textbox"][aria-multiline="true"]');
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

  // A compose marker (or a Message Body label) on a non-editable element is a
  // read-only preview, not a compose editor. Registering it would make the
  // controller check, underline and offer fixes for text the user cannot edit.
  const matched = candidates.filter((el) => isGmailCompose(el) && isEditable(el));

  // A compose container can hold several editables (recipient chips, the body,
  // quick widgets). When that happens, keep only the ones carrying a real body
  // signal so a single compose window never registers multiple editors.
  const editableMatches = matched.filter(isEditable);
  const allowed = new Set<HTMLElement>();
  const groups = new Map<Element, HTMLElement[]>();
  for (const el of editableMatches) {
    const key = nearestComposeContainer(el) ?? el;
    const group = groups.get(key) ?? [];
    group.push(el);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const bodies = group.filter(isBodyEditorSignal);
    for (const el of bodies.length > 0 ? bodies : group) allowed.add(el);
  }

  const result: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();

  for (const el of matched) {
    if (seen.has(el)) continue;
    if (!isEditable(el) && matched.some((other) => isEditable(other) && el.contains(other))) {
      continue;
    }
    if (isEditable(el) && !allowed.has(el)) continue;
    seen.add(el);
    result.push(el);
  }

  return result;
}
