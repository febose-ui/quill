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

function applyToTextControl(
  field: HTMLTextAreaElement | HTMLInputElement,
  value: string,
  issue: ReplacementIssue,
): boolean {
  const text = field.value;
  const range = resolveRange(text, issue);
  if (!range) return false;

  setNativeValue(field, text.slice(0, range.start) + value + text.slice(range.end));
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/** Map an absolute character offset to a text node + offset within `root`. */
function textPointAt(root: Node, target: number): TextPoint | null {
  let consumed = 0;
  let result: TextPoint | null = null;

  const visit = (node: Node): boolean => {
    if (node.nodeType === TEXT_NODE) {
      const text = node.textContent ?? '';
      if (consumed + text.length >= target) {
        result = {
          node: node as Text,
          offset: Math.max(0, Math.min(text.length, target - consumed)),
        };
        return true;
      }
      consumed += text.length;
      return false;
    }
    for (const child of Array.from(node.childNodes)) {
      if (visit(child)) return true;
    }
    return false;
  };

  visit(root);
  return result;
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

  const domRange = document.createRange();
  try {
    domRange.setStart(start.node, start.offset);
    domRange.setEnd(end.node, end.offset);
  } catch {
    return false;
  }
  if (domRange.toString() !== issue.original) return false;

  domRange.deleteContents();
  domRange.insertNode(document.createTextNode(value));
  field.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

/**
 * Apply the chosen replacement to the only place we may mutate: the editor.
 *
 * This is the single safe editor-edit implementation, shared by suggestion-card
 * Accept actions and by APPLY_REPLACEMENT messages from the side panel. It
 * refuses to touch text that has drifted from the checked issue and returns
 * true only when the edit was made (and an input event was fired).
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
 * Mount a suggestion card for the first issue of a fresh CHECK_RESULT, anchored
 * near `field`. Returns an idempotent dismiss function; the card also closes
 * itself on Escape / its close button, and those paths share the same cleanup.
 */
export function showSuggestionFor(
  field: HTMLElement,
  issues: readonly Issue[],
  options: SuggestionOptions = {},
): () => void {
  const issue = issues[0];
  if (!issue) return () => undefined;

  const handlers = createContractHandlers(issue, {
    send: options.send,
    applyReplacement: (value, target) => applyReplacement(field, value, target),
  });

  const card = renderSuggestionCard(issue, handlers);
  positionCard(card, field);
  document.body.appendChild(card);

  let dismissed = false;
  return () => {
    if (dismissed) return;
    dismissed = true;
    closeSuggestionCard(card);
  };
}
