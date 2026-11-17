/**
 * Bridge between the underline controller and the suggestion-card subsystem.
 *
 * A CHECK_RESULT asks this module to mount a card for one issue near the active
 * field. The card is pure DOM; this module is the only place that mutates the
 * editor, and it does so exclusively from an explicit Accept action. Issue
 * offsets stay absolute (0-based, inclusive start / exclusive end) into the
 * field's current text. No network and no model code: the card itself renders
 * the literal "AI not connected".
 */

import type { Issue } from '@quill/core';
import {
  closeSuggestionCard,
  createContractHandlers,
  renderSuggestionCard,
  type SendMessage,
} from '@quill/extension/cards';

const CARD_OFFSET_Y = 6;
const TEXT_NODE = 3;

export interface SuggestionOptions {
  /** Message sink for Ignore / Add-to-dictionary; defaults to chrome.runtime. */
  send?: SendMessage;
  /**
   * Zero-based index of the issue to display first. Defaults to 0; callers may
   * also pass it as the fourth argument to showSuggestionFor. Out-of-range
   * values are clamped to the available issues.
   */
  currentIndex?: number;
}

/** Clamp a requested index into the valid range for a non-empty issue list. */
function clampIndex(value: number, total: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(total - 1, Math.floor(value)));
}

interface TextRange {
  start: number;
  end: number;
}

interface TextPoint {
  node: Text;
  offset: number;
}

/** The only issue fields the safe edit path needs to verify and splice text. */
export type ReplacementIssue = Pick<Issue, 'start' | 'end' | 'original'>;

/** Resolve an issue's absolute offsets against the field's current text. */
function resolveRange(text: string, issue: ReplacementIssue): TextRange | null {
  if (!Number.isFinite(issue.start) || !Number.isFinite(issue.end)) return null;
  const start = Math.max(0, Math.min(text.length, Math.floor(issue.start)));
  const end = Math.max(start, Math.min(text.length, Math.floor(issue.end)));
  if (end <= start) return null;
  // Never mutate text that no longer matches the issue we are showing.
  if (text.slice(start, end) !== issue.original) return null;
  return { start, end };
}

/**
 * Move a selection/caret offset across the replacement of [start, end).
 * Offsets before the fix stay put, offsets after it shift by the length delta,
 * and an offset inside the replaced text lands just after the replacement.
 */
function shiftOffset(offset: number, range: TextRange, insertedLength: number): number {
  const delta = insertedLength - (range.end - range.start);
  if (offset <= range.start) return offset;
  if (offset >= range.end) return offset + delta;
  return range.start + insertedLength;
}

/** Write via the prototype's native setter so framework value tracking sees it. */
function setNativeValue(field: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  try {
    if (setter) setter.call(field, value);
    else field.value = value;
  } catch {
    field.value = value;
  }
}

/**
 * The browser-native, undoable edit path. `execCommand('insertText')` records
 * the change on the native undo stack and leaves the caret after the inserted
 * text. It is used whenever the browser exposes it; the direct-setter fallback
 * below is only for environments (or embedded editors) that do not.
 */
function tryNativeInsertInControl(
  field: HTMLTextAreaElement | HTMLInputElement,
  range: TextRange,
  value: string,
  expected: string,
): boolean {
  const doc = field.ownerDocument;
  const execCommand = doc.execCommand;
  if (typeof execCommand !== 'function') return false;
  try {
    field.focus();
    field.setSelectionRange(range.start, range.end);
    return execCommand.call(doc, 'insertText', false, value) === true && field.value === expected;
  } catch {
    return false;
  }
}

function restoreControlSelection(
  field: HTMLTextAreaElement | HTMLInputElement,
  selection: TextRange,
  range: TextRange,
  insertedLength: number,
): void {
  try {
    field.setSelectionRange(
      shiftOffset(selection.start, range, insertedLength),
      shiftOffset(selection.end, range, insertedLength),
    );
  } catch {
    /* some input types do not support selection ranges */
  }
}

function applyToTextControl(
  field: HTMLTextAreaElement | HTMLInputElement,
  value: string,
  issue: ReplacementIssue,
): boolean {
  const text = field.value;
  const range = resolveRange(text, issue);
  if (!range) return false;

  const selection = { start: field.selectionStart ?? 0, end: field.selectionEnd ?? 0 };
  const next = text.slice(0, range.start) + value + text.slice(range.end);
  if (tryNativeInsertInControl(field, range, value, next)) return true;

  setNativeValue(field, next);
  restoreControlSelection(field, selection, range, value.length);
  // Native insert commands emit their own input event; only the fallback does.
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/** Map an absolute character offset to a text node + offset within `root`. */
function textPointAt(root: Node, target: number): TextPoint | null {
  const nodes: Text[] = [];
  const collect = (node: Node): void => {
    if (node.nodeType === TEXT_NODE) {
      nodes.push(node as Text);
      return;
    }
    node.childNodes.forEach(collect);
  };
  collect(root);

  let consumed = 0;
  for (const node of nodes) {
    const length = node.textContent?.length ?? 0;
    // Prefer the *start* of the node that contains the offset. Using >= here
    // anchors a boundary offset to the END of the previous node, which made a
    // one-word fix insert its text into the wrong (previous) DOM node.
    if (consumed + length > target) {
      return { node, offset: Math.max(0, target - consumed) };
    }
    consumed += length;
  }
  // target === total length: anchor at the end of the final text node.
  const last = nodes[nodes.length - 1];
  if (!last) return null;
  const lastLength = last.textContent?.length ?? 0;
  return { node: last, offset: Math.max(0, Math.min(lastLength, target - consumed + lastLength)) };
}

/** Absolute character offset of a DOM point inside `root`. */
function absoluteTextOffset(root: HTMLElement, container: Node, offset: number): number {
  let consumed = 0;
  let found = false;
  const visit = (node: Node): boolean => {
    if (node.nodeType === TEXT_NODE) {
      if (node === container) {
        found = true;
        return true;
      }
      consumed += node.textContent?.length ?? 0;
      return false;
    }
    for (const child of Array.from(node.childNodes)) {
      if (visit(child)) return true;
    }
    return false;
  };
  visit(root);
  return consumed + (found ? offset : 0);
}

interface DomSelection {
  start: number;
  end: number;
}

function currentSelection(doc: Document): Selection | null {
  return doc.defaultView?.getSelection() ?? window.getSelection();
}

function captureDomSelection(field: HTMLElement): DomSelection | null {
  const selection = currentSelection(field.ownerDocument);
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.startContainer) || !field.contains(range.endContainer)) return null;
  return {
    start: absoluteTextOffset(field, range.startContainer, range.startOffset),
    end: absoluteTextOffset(field, range.endContainer, range.endOffset),
  };
}

function restoreDomSelection(
  field: HTMLElement,
  captured: DomSelection | null,
  range: TextRange,
  insertedLength: number,
): void {
  if (!captured) return;
  const from = textPointAt(field, shiftOffset(captured.start, range, insertedLength));
  const to = textPointAt(field, shiftOffset(captured.end, range, insertedLength));
  if (!from || !to) return;
  const selection = currentSelection(field.ownerDocument);
  if (!selection) return;
  const domRange = field.ownerDocument.createRange();
  try {
    domRange.setStart(from.node, from.offset);
    domRange.setEnd(to.node, to.offset);
    selection.removeAllRanges();
    selection.addRange(domRange);
  } catch {
    /* a detached/structured editor may reject the restored range */
  }
}

/**
 * Replace text inside the existing text nodes instead of deleting the DOM
 * range and inserting a new node. deleteContents() + insertNode() re-parented
 * the replacement into the editor root whenever the range crossed elements,
 * which corrupts Notion-style / Outlook-style block editors and long documents.
 */
function replaceTextNodesInPlace(
  field: HTMLElement,
  start: TextPoint,
  end: TextPoint,
  value: string,
): void {
  if (start.node === end.node) {
    const data = start.node.data;
    start.node.data = data.slice(0, start.offset) + value + data.slice(end.offset);
    return;
  }

  const nodes: Text[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === TEXT_NODE) {
      nodes.push(node as Text);
      return;
    }
    node.childNodes.forEach(visit);
  };
  visit(field);

  const first = nodes.indexOf(start.node);
  const last = nodes.indexOf(end.node);
  if (first < 0 || last < first) return;
  for (let i = first + 1; i < last; i += 1) nodes[i]!.data = '';
  nodes[first]!.data = nodes[first]!.data.slice(0, start.offset) + value;
  nodes[last]!.data = nodes[last]!.data.slice(end.offset);
}

function tryNativeInsertInDom(
  field: HTMLElement,
  domRange: Range,
  value: string,
  expected: string,
): boolean {
  const doc = field.ownerDocument;
  const execCommand = doc.execCommand;
  if (typeof execCommand !== 'function') return false;
  try {
    const selection = currentSelection(doc);
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(domRange);
    }
    return (
      execCommand.call(doc, 'insertText', false, value) === true &&
      (field.textContent ?? '') === expected
    );
  } catch {
    return false;
  }
}

function applyToContentEditable(
  field: HTMLElement,
  value: string,
  issue: ReplacementIssue,
): boolean {
  const text = field.textContent ?? '';
  const range = resolveRange(text, issue);
  if (!range) return false;

  const start = textPointAt(field, range.start);
  const end = textPointAt(field, range.end);
  if (!start || !end) return false;

  const domRange = field.ownerDocument.createRange();
  try {
    domRange.setStart(start.node, start.offset);
    domRange.setEnd(end.node, end.offset);
  } catch {
    return false;
  }
  if (domRange.toString() !== issue.original) return false;

  const expected = text.slice(0, range.start) + value + text.slice(range.end);
  const captured = captureDomSelection(field);
  if (tryNativeInsertInDom(field, domRange, value, expected)) return true;

  replaceTextNodesInPlace(field, start, end, value);
  restoreDomSelection(field, captured, range, value.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/**
 * Apply the chosen replacement to the only place we may mutate: the editor.
 *
 * This is the single safe editor-edit implementation, shared by suggestion-card
 * Accept actions and by APPLY_REPLACEMENT messages from the side panel. It
 * refuses to touch text that has drifted from the checked issue, keeps the
 * caret/selection, and returns true only when the edit was made.
 */
export function applyReplacement(
  field: HTMLElement,
  value: string,
  issue: ReplacementIssue,
): boolean {
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    return applyToTextControl(field, value, issue);
  }
  return applyToContentEditable(field, value, issue);
}

/** Place the card just below the field so it never covers the caret. */
function positionCard(card: HTMLElement, field: HTMLElement): void {
  const rect = field.getBoundingClientRect();
  card.style.left = `${Math.max(0, rect.left + window.scrollX)}px`;
  card.style.top = `${rect.bottom + window.scrollY + CARD_OFFSET_Y}px`;
  card.style.zIndex = '2147483647';
}

/**
 * Mount a suggestion card for a fresh CHECK_RESULT, anchored near `field`.
 *
 * The full issue list is kept locally so the card can show "n of N" and move
 * between issues with its previous/next controls. Navigation only swaps the
 * displayed issue (and rebuilds its action handlers); it never re-checks the
 * text or sends a message. Accept / Ignore / Add-to-dictionary always act on
 * the issue currently displayed. Escape, the close button and the returned
 * dismiss function still tear the card down.
 *
 * `currentIndex` may be supplied either on `options` or as the fourth argument;
 * both are optional so existing two- and three-argument callers keep working.
 */
export function showSuggestionFor(
  field: HTMLElement,
  issues: readonly Issue[],
  options: SuggestionOptions = {},
  currentIndex = options.currentIndex ?? 0,
): () => void {
  if (issues.length === 0) return () => undefined;

  let index = clampIndex(currentIndex, issues.length);
  let dismissed = false;
  let card: HTMLElement | null = null;

  const dismiss = (): void => {
    if (dismissed) return;
    dismissed = true;
    if (card) {
      closeSuggestionCard(card);
      card = null;
    }
  };

  const mount = (): void => {
    // Close the previous card first: that also removes its document-level
    // Escape listener so navigation does not accumulate listeners.
    if (card) {
      closeSuggestionCard(card);
      card = null;
    }
    if (dismissed) return;

    const issue = issues[index];
    if (!issue) return;

    const handlers = createContractHandlers(issue, {
      send: options.send,
      applyReplacement: (value, target) => applyReplacement(field, value, target),
    });

    const nextCard = renderSuggestionCard(issue, handlers, {
      currentIndex: index,
      total: issues.length,
      onPrevious: (): void => {
        if (dismissed || index <= 0) return;
        index -= 1;
        mount();
      },
      onNext: (): void => {
        if (dismissed || index >= issues.length - 1) return;
        index += 1;
        mount();
      },
    });

    positionCard(nextCard, field);
    card = nextCard;
    document.body.appendChild(card);
  };

  mount();
  return dismiss;
}
