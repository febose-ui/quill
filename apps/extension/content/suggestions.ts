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

import { isLocked, selectionAround } from './fields';
import { replaceInEditor } from './richEdit';
import { isShown, keepOver, mountOver } from './placement';
import { plainSpaces, readDomText, textOffsetOf, textPointAt, type TextPoint } from './fieldText';

const CARD_OFFSET_Y = 6;
const TEXT_NODE = 3;

export interface SuggestionOptions {
  /** Message sink for Ignore / Add-to-dictionary; defaults to chrome.runtime. */
  send?: SendMessage;
  /** The person closed the card with Escape or its close button. */
  onDismiss?: () => void;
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

/** The only issue fields the safe edit path needs to verify and splice text. */
export type ReplacementIssue = Pick<Issue, 'start' | 'end' | 'original'>;

/** Resolve an issue's absolute offsets against the field's current text. */
function resolveRange(text: string, issue: ReplacementIssue): TextRange | null {
  if (!Number.isFinite(issue.start) || !Number.isFinite(issue.end)) return null;
  const start = Math.max(0, Math.min(text.length, Math.floor(issue.start)));
  const end = Math.max(start, Math.min(text.length, Math.floor(issue.end)));
  if (end <= start) return null;
  // Never mutate text that no longer matches the issue we are showing.
  if (plainSpaces(text.slice(start, end)) !== plainSpaces(issue.original)) return null;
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

interface DomSelection {
  start: number;
  end: number;
}

function captureDomSelection(field: HTMLElement): DomSelection | null {
  const selection = selectionAround(field);
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.startContainer) || !field.contains(range.endContainer)) return null;
  const content = readDomText(field);
  return {
    start: textOffsetOf(content, range.startContainer, range.startOffset),
    end: textOffsetOf(content, range.endContainer, range.endOffset),
  };
}

/** Where the caret is in the field's text, or null when text is selected or the caret is elsewhere. */
export function caretIn(field: HTMLElement): number | null {
  const selection =
    field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
      ? { start: field.selectionStart, end: field.selectionEnd }
      : captureDomSelection(field);
  return selection && selection.start === selection.end ? selection.start : null;
}

function restoreDomSelection(
  field: HTMLElement,
  captured: DomSelection | null,
  range: TextRange,
  insertedLength: number,
): void {
  if (!captured) return;
  const content = readDomText(field);
  const from = textPointAt(content, shiftOffset(captured.start, range, insertedLength));
  const to = textPointAt(content, shiftOffset(captured.end, range, insertedLength));
  if (!from || !to) return;
  const selection = selectionAround(field);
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

/** Edits to rich editors take a few frames; they run one after another. */
let editing: Promise<unknown> = Promise.resolve();

function applyToContentEditable(
  field: HTMLElement,
  value: string,
  issue: ReplacementIssue,
): boolean | Promise<boolean> {
  const { text } = readDomText(field);
  const range = resolveRange(text, issue);
  if (!range) return false;
  if (typeof field.ownerDocument.execCommand !== 'function') {
    return editPageText(field, value, issue);
  }
  const edit = editing.then(async () => {
    if (isLocked(field) || !field.isConnected) return false;
    const done = await replaceInEditor(field, text, range.start, range.end, value);
    return done ?? editPageText(field, value, issue);
  });
  editing = edit.catch(() => undefined);
  return edit.catch(() => false);
}

/** Change the page's text directly, for boxes that no editor or browser command will edit. */
function editPageText(field: HTMLElement, value: string, issue: ReplacementIssue): boolean {
  const content = readDomText(field);
  const { text } = content;
  const range = resolveRange(text, issue);
  if (!range) return false;

  const start = textPointAt(content, range.start);
  const end = textPointAt(content, range.end);
  if (!start || !end) return false;

  const domRange = field.ownerDocument.createRange();
  try {
    domRange.setStart(start.node, start.offset);
    domRange.setEnd(end.node, end.offset);
  } catch {
    return false;
  }
  const joined = (part: string): string => part.replaceAll('\n', '');
  if (plainSpaces(joined(domRange.toString())) !== plainSpaces(joined(issue.original)))
    return false;

  const captured = captureDomSelection(field);
  replaceTextNodesInPlace(field, start, end, value);
  // A break between two blocks survives this edit, so measure what really changed.
  const inserted = readDomText(field).text.length - text.length + (range.end - range.start);
  restoreDomSelection(field, captured, range, inserted);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/**
 * Apply the chosen replacement to the only place we may mutate: the editor.
 *
 * This is the single safe editor-edit implementation, shared by suggestion-card
 * Accept actions and by APPLY_REPLACEMENT messages from the side panel. It
 * refuses to touch text that has drifted from the checked issue, keeps the
 * caret/selection, and gives true only when the edit was made: at once, or for a
 * rich editor in a browser once the editor has taken it.
 */
export function applyReplacement(
  field: HTMLElement,
  value: string,
  issue: ReplacementIssue,
): boolean | Promise<boolean> {
  if (isLocked(field)) return false;
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    return applyToTextControl(field, value, issue);
  }
  return applyToContentEditable(field, value, issue);
}

/** An accepted fix: `start` identifies it to the sender, `at` is where it is now. */
interface AcceptedFix {
  ruleId: string;
  start: number;
  at: number;
  value: string;
  original: string;
}

const MAX_REMEMBERED_FIXES = 100;
/** Newest first. */
const acceptedFixes = new WeakMap<HTMLElement, AcceptedFix[]>();

/** Later fixes earlier in the text move the ones after them. */
function shiftFixes(fixes: AcceptedFix[], from: number, delta: number): void {
  for (const fix of fixes) if (fix.at > from) fix.at += delta;
}

/** Run `then` once an edit is made, whether that is now or a few frames from now. */
function whenMade(made: boolean | Promise<boolean>, then: () => void): boolean | Promise<boolean> {
  const finish = (ok: boolean): boolean => {
    if (ok) then();
    return ok;
  };
  return typeof made === 'boolean' ? finish(made) : made.then(finish);
}

/** Apply a fix and remember it, so that Undo still works after the text is checked again. */
export function acceptReplacement(
  field: HTMLElement,
  value: string,
  issue: Issue,
): boolean | Promise<boolean> {
  return whenMade(applyReplacement(field, value, issue), () => remember(field, value, issue));
}

function remember(field: HTMLElement, value: string, issue: Issue): void {
  const fixes = acceptedFixes.get(field) ?? [];
  shiftFixes(fixes, issue.start, value.length - issue.original.length);
  fixes.unshift({
    ruleId: issue.ruleId,
    start: issue.start,
    at: issue.start,
    value,
    original: issue.original,
  });
  acceptedFixes.set(field, fixes.slice(0, MAX_REMEMBERED_FIXES));
}

/** Put the original text back, unless the fixed words were changed since. */
export function undoReplacement(
  field: HTMLElement,
  ruleId: string,
  start: number,
): boolean | Promise<boolean> {
  const fixes = acceptedFixes.get(field) ?? [];
  const fix = fixes.find((item) => item.ruleId === ruleId && item.start === start);
  if (!fix) return false;
  const target = { start: fix.at, end: fix.at + fix.value.length, original: fix.value };
  return whenMade(applyReplacement(field, fix.original, target), () => {
    fixes.splice(fixes.indexOf(fix), 1);
    shiftFixes(fixes, fix.at, fix.original.length - fix.value.length);
  });
}

/**
 * Place the card just below the field so it never covers the caret, or above it
 * when it would hang off the window. A page behind a dialog does not scroll, so
 * there the card stays in view even if it has to cover part of the field.
 */
function positionCard(card: HTMLElement, field: HTMLElement): void {
  const rect = field.getBoundingClientRect();
  card.style.left = `${Math.max(0, rect.left + window.scrollX)}px`;
  let top = rect.bottom + CARD_OFFSET_Y;
  if (top + card.offsetHeight > window.innerHeight) {
    const above = rect.top - CARD_OFFSET_Y - card.offsetHeight;
    if (above >= 0) top = above;
    else if (card.hasAttribute('popover')) {
      top = Math.max(0, window.innerHeight - CARD_OFFSET_Y - card.offsetHeight);
    }
  }
  card.style.top = `${top + window.scrollY}px`;
  card.style.right = 'auto';
  card.style.bottom = 'auto';
  card.style.zIndex = '2147483647';
  card.style.visibility = isShown(field) ? '' : 'hidden';
}

let shown: { card: HTMLElement; field: HTMLElement } | null = null;

/** Keep the open card beside its field after the page moved or hid the field. */
export function repositionSuggestion(): void {
  if (!shown?.card.isConnected) return;
  const { card, field } = shown;
  // A dialog that opened again is drawn above a card from last time.
  keepOver(card, field, card.style.visibility === 'hidden' && isShown(field));
  positionCard(card, field);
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
      applyReplacement: (value, target) => acceptReplacement(field, value, target),
      applyUndo: (_value, target) => undoReplacement(field, target.ruleId, target.start),
    });

    const nextCard = renderSuggestionCard(
      issue,
      { ...handlers, onDismiss: options.onDismiss },
      {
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
      },
    );

    card = nextCard;
    mountOver(card, field);
    positionCard(card, field);
    shown = { card, field };
  };

  mount();
  return dismiss;
}
