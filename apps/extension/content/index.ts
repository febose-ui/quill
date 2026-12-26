/**
 * Content-script controller.
 *
 * Observes editable fields (textarea, [contenteditable], Gmail's
 * .ark-apa-container), tracks focus/input, requests local checks from the
 * background over chrome.runtime messaging, and paints the resulting issues
 * as a non-interactive overlay. It never mutates the user's text.
 *
 * It also mirrors the active editor's text to the background with the local
 * EDITOR_TEXT contract message so the side panel can check/render it live.
 * External observers (e.g. the Gmail compose observer) can feed editors in
 * through registerEditor()/unregisterEditor().
 *
 * The lead's bundle entry should call start() once when the script loads.
 */

import type { Issue } from '@quill/core';
import { isMessage, type Message } from '@quill/extension/shared/messages';
import { changedWords } from './changes';
import { plainSpaces } from './fieldText';
import {
  eventTarget,
  findEditableField,
  findEditableFields,
  focusedElement,
  isEditableField,
  readFieldText,
} from './fields';
import { buildDecorationPlan } from './logic';
import {
  getOverlay,
  redraw,
  redrawAll,
  refreshMoved,
  removeAllOverlays,
  removeOverlay,
  repositionAll,
  renderPlan,
} from './overlay';
import {
  acceptReplacement,
  applyReplacement,
  caretIn,
  repositionSuggestion,
  showSuggestionFor,
  undoReplacement,
} from './suggestions';

export { buildDecorationPlan, issueToRange } from './logic';
export type { Decoration, DecorationPlan, DecorationRange } from './logic';
export { findEditableField, findEditableFields, isEditableField, isGmailEditor } from './fields';
export {
  getOverlay,
  positionOverlay,
  redraw,
  redrawAll,
  removeAllOverlays,
  removeOverlay,
} from './overlay';

/** How often to look for fields the page moved or restyled without an event. */
const LAYOUT_CHECK_MS = 500;

let started = false;
let activeField: HTMLElement | null = null;
let requestCounter = 0;
let inputTimer: ReturnType<typeof setTimeout> | null = null;
/** The active field's text when it was last sent to be checked. */
let sentText: string | null = null;

const pendingByRequest = new Map<string, HTMLElement>();
const textByRequest = new Map<string, string>();
/** Most recent checked issues per field, used to verify APPLY_REPLACEMENT edits. */
const issuesByField = new Map<HTMLElement, Issue[]>();
const knownFields = new Set<HTMLElement>();
let observer: MutationObserver | null = null;
let fieldResizeObserver: ResizeObserver | null = null;
/** Desktop browser zoom resizes the visual viewport, not always `window`. */
let visualViewportTarget: VisualViewport | null = null;
let dismissSuggestion: (() => void) | null = null;
/** The field whose card the person closed: it stays closed until they click an underlined word. */
let closedIn: HTMLElement | null = null;
let layoutTimer: ReturnType<typeof setInterval> | null = null;

/** Dismiss any suggestion card from a previous result / field. */
function clearSuggestion(): void {
  if (!dismissSuggestion) return;
  dismissSuggestion();
  dismissSuggestion = null;
}

function showCard(field: HTMLElement, issues: Issue[], index = 0): void {
  clearSuggestion();
  if (issues.length === 0) return;
  dismissSuggestion = showSuggestionFor(field, issues, {
    currentIndex: index,
    onDismiss: () => {
      closedIn = field;
    },
  });
}

function chromeRuntime(): typeof chrome.runtime | null {
  if (typeof chrome === 'undefined' || !chrome.runtime) return null;
  return chrome.runtime;
}

function nextRequestId(): string {
  requestCounter += 1;
  // Frames of one page count separately.
  return `quill-${Date.now()}-${requestCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Ask the background to check the field's text (contract: CHECK_REQUEST). */
export function requestCheck(field: HTMLElement): void {
  const runtime = chromeRuntime();
  if (!runtime) return;

  const text = readFieldText(field);
  if (field === activeField) sentText = text;
  const requestId = nextRequestId();
  pendingByRequest.set(requestId, field);
  textByRequest.set(requestId, text);

  const discard = (): void => {
    pendingByRequest.delete(requestId);
    textByRequest.delete(requestId);
  };

  const message: Message = { type: 'CHECK_REQUEST', requestId, text };
  try {
    void Promise.resolve(runtime.sendMessage(message))
      .then((response: unknown) => {
        // The background replies to CHECK_REQUEST through `sendResponse`, which
        // Chrome surfaces as the value of the `sendMessage` promise. Feed that
        // value through the same path used for broadcast CHECK_RESULT messages.
        if (response !== undefined) handleMessage(response);
      })
      // A failed check never produces a CHECK_RESULT, so drop its correlation
      // entries instead of leaking them for the life of the page.
      .catch(discard);
  } catch {
    /* background not available - checks are simply skipped */
    discard();
  }
}

/**
 * Mirror the active editor's current text to the background/panel with the
 * local EDITOR_TEXT contract message. Reading is side-effect free: the field's
 * text is never mutated here. The message has no response we act on.
 */
function broadcastEditorText(field: HTMLElement): void {
  const runtime = chromeRuntime();
  if (!runtime) return;

  const message: Message = { type: 'EDITOR_TEXT', text: readFieldText(field) };
  try {
    void Promise.resolve(runtime.sendMessage(message)).catch(() => undefined);
  } catch {
    /* background not available - the mirror is simply skipped */
  }
}

function scheduleCheck(field: HTMLElement): void {
  if (inputTimer !== null) clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    inputTimer = null;
    // A newer field may have become active while this debounce was pending.
    if (field !== activeField) return;
    requestCheck(field);
    broadcastEditorText(field);
  }, 120);
}

/**
 * Check the active field again if its text changed without an `input` event:
 * rich editors handle Enter, undo and paste themselves, and pages clear a box
 * once its message is sent.
 */
function noticeSilentEdit(): void {
  if (!activeField || inputTimer !== null) return;
  if (readFieldText(activeField) !== sentText) scheduleCheck(activeField);
}

function setActiveField(field: HTMLElement): void {
  if (activeField === field) return;
  clearSuggestion();
  if (activeField) removeOverlay(activeField);
  activeField = field;
  closedIn = null;
  // Watch for size-only reflows (e.g. a panel opening) that no window resize
  // event would otherwise announce.
  fieldResizeObserver?.disconnect();
  fieldResizeObserver?.observe(field);
  redraw(field);
  requestCheck(field);
  broadcastEditorText(field);
}

/** True when `field` itself or a descendant currently owns DOM focus. */
function fieldHasFocus(field: HTMLElement): boolean {
  const active = focusedElement();
  return active !== null && (field === active || field.contains(active));
}

/**
 * Register an editor discovered by an external observer (e.g. the Gmail
 * compose observer) with this controller. Native detection and observers may
 * both find the same element; registering it is idempotent.
 *
 * Gmail can keep several compose windows open at once. A newly observed editor
 * must not steal the active field from an editor the user is actually typing
 * in: only promote it when it already owns focus, or when there is no live
 * active field. Otherwise it is remembered (for later focus/removal handling)
 * without moving checks, underlines or cards onto it.
 */
export function registerEditor(el: HTMLElement): void {
  knownFields.add(el);
  if (activeField === el) return;

  const incomingFocused = fieldHasFocus(el);
  const active = activeField;
  const activeIsLive = active !== null && active.isConnected;

  if (activeIsLive && active !== null && fieldHasFocus(active) && !incomingFocused) {
    // A different, focused editor owns the active field. Register this one
    // without hijacking the user's current compose.
    return;
  }

  if (!activeIsLive || incomingFocused) setActiveField(el);
}

/**
 * Unregister an externally discovered editor and drop all state tied to it.
 * Safe to call for an element that was never registered.
 */
export function unregisterEditor(el: HTMLElement): void {
  knownFields.delete(el);
  issuesByField.delete(el);

  if (activeField === el) {
    clearSuggestion();
    removeOverlay(el);
    fieldResizeObserver?.disconnect();
    activeField = null;
  }

  // Invalidate any in-flight checks for this editor so a late CHECK_RESULT
  // cannot resurrect its overlay/card after it has been removed.
  for (const [requestId, field] of pendingByRequest) {
    if (field === el) {
      pendingByRequest.delete(requestId);
      textByRequest.delete(requestId);
    }
  }
}

/**
 * Apply a side-panel APPLY_REPLACEMENT to the active field through the same
 * safe edit path suggestion cards use. The covered text is only touched when a
 * matching checked issue confirms what [start, end) should contain.
 */
function applyReplacementFromMessage(
  message: Extract<Message, { type: 'APPLY_REPLACEMENT' }>,
): void {
  const field = activeField;
  if (!field) return;

  const issues = issuesByField.get(field) ?? [];
  const issue = issues.find(
    (candidate) =>
      candidate.ruleId === message.ruleId &&
      candidate.start === message.start &&
      candidate.end === message.end,
  );
  // Without a matching checked issue we cannot verify the covered text.
  if (!issue) return;

  acceptReplacement(field, message.value, issue);
}

/**
 * Undo an accepted fix, from memory if this page made it. Otherwise the checked issue still carries the original text; the
 * message describes the range now occupied by the replacement. Verify that
 * range reads as `value`, then splice the original back through the same safe
 * edit path. Without a matching cached issue nothing is touched.
 */
function undoReplacementFromMessage(message: Extract<Message, { type: 'UNDO_REPLACEMENT' }>): void {
  const field = activeField;
  if (!field) return;
  if (undoReplacement(field, message.ruleId, message.start)) return;

  const issues = issuesByField.get(field) ?? [];
  const issue = issues.find(
    (candidate) => candidate.ruleId === message.ruleId && candidate.start === message.start,
  );
  if (!issue) return;

  const target: Issue = {
    ...issue,
    start: message.start,
    end: message.end,
    original: message.value,
  };
  applyReplacement(field, issue.original, target);
}

/**
 * Replace the active field's text with a rewrite of it, through the same safe,
 * undoable edit path the suggestion cards use. If the user edited the field since
 * the rewrite was computed, nothing is touched. A plain box takes the rewrite in
 * one edit; in a rich editor only the words that changed are replaced, so links,
 * bold text and lists stay.
 */
async function replaceDocumentFromMessage(
  message: Extract<Message, { type: 'REPLACE_DOCUMENT' }>,
): Promise<void> {
  const field = activeField;
  const { expectedText, text } = message;
  if (!field) return;
  // The browser writes some of a rich editor's spaces as non-breaking ones.
  if (plainSpaces(readFieldText(field)) !== plainSpaces(expectedText)) return;

  const words =
    field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
      ? null
      : changedWords(plainSpaces(expectedText), plainSpaces(text));
  const whole = { start: 0, end: expectedText.length, original: expectedText, value: text };
  // Last first, so that the places of the others still hold.
  for (const change of (words ?? [whole]).reverse()) {
    const made = applyReplacement(field, change.value, change);
    if (!(typeof made === 'boolean' ? made : await made)) return;
  }
}

function handleMessage(raw: unknown): void {
  if (!isMessage(raw)) return;
  const message = raw as Message;
  if (message.type === 'APPLY_REPLACEMENT') {
    applyReplacementFromMessage(message);
    return;
  }
  if (message.type === 'UNDO_REPLACEMENT') {
    undoReplacementFromMessage(message);
    return;
  }
  if (message.type === 'REPLACE_DOCUMENT') {
    void replaceDocumentFromMessage(message);
    return;
  }
  if (message.type === 'GET_EDITOR_TEXT') {
    if (activeField) broadcastEditorText(activeField);
    return;
  }
  if (message.type === 'IGNORE_ISSUE') {
    if (activeField) requestCheck(activeField);
    return;
  }
  if (message.type !== 'CHECK_RESULT') return;

  const field = pendingByRequest.get(message.requestId);
  if (!field) return;
  pendingByRequest.delete(message.requestId);
  const requestedText = textByRequest.get(message.requestId);
  textByRequest.delete(message.requestId);

  // A new result supersedes whatever card was showing for the previous one.
  clearSuggestion();

  const text = readFieldText(field);
  if (requestedText !== text) {
    // Text changed while the check was in flight: ask again for fresh results.
    requestCheck(field);
    return;
  }

  // Cache the checked issues so a later APPLY_REPLACEMENT can verify the
  // exact text it is allowed to replace before mutating the field.
  issuesByField.set(field, [...message.issues]);

  if (message.showUnderlines === false) removeOverlay(field);
  else renderPlan(field, buildDecorationPlan(text, message.issues));
  if (field === activeField && field !== closedIn) showCard(field, message.issues);
}

/** Settings changed in the popup: refresh what this page and the panel show. */
function onStorageChanged(changes: Record<string, unknown>, area: string): void {
  if (area !== 'local' || !('settings' in changes) || !activeField) return;
  requestCheck(activeField);
  broadcastEditorText(activeField);
}

function chromeStorageEvents(): typeof chrome.storage.onChanged | null {
  if (typeof chrome === 'undefined') return null;
  return chrome.storage?.onChanged ?? null;
}

function onFocusIn(event: FocusEvent): void {
  const field = findEditableField(eventTarget(event));
  if (field) setActiveField(field);
}

function onInput(event: Event): void {
  const field = findEditableField(eventTarget(event));
  if (!field) return;
  if (field !== activeField) setActiveField(field);
  else scheduleCheck(field);
}

/** Open the card of the underlined word that was clicked. */
function onClick(event: MouseEvent): void {
  const field = findEditableField(eventTarget(event));
  if (!field || field !== activeField || !getOverlay(field)) return;
  const caret = caretIn(field);
  if (caret === null) return;
  const issues = issuesByField.get(field) ?? [];
  const text = readFieldText(field);
  const index = issues.findIndex(
    ({ start, end, original }) =>
      start <= caret && caret <= end && text.slice(start, end) === original,
  );
  if (index < 0) return;
  closedIn = null;
  showCard(field, issues, index);
}

function registerField(field: HTMLElement): void {
  if (knownFields.has(field)) return;
  knownFields.add(field);
}

/**
 * Drop state for any registered editor that has been detached from the DOM
 * (e.g. Gmail closing/discarding a compose or an SPA navigation). This clears
 * its overlay, suggestion card, cached issues and pending checks; if it was the
 * active field, `unregisterEditor` also resets the active field so a later
 * result cannot resurrect an orphaned editor.
 */
function unregisterDetachedFields(): void {
  for (const field of Array.from(knownFields)) {
    if (!field.isConnected) unregisterEditor(field);
  }
  // An editor focused before native detection may be active without ever
  // having been added to knownFields; cover that case too.
  if (activeField && !activeField.isConnected) unregisterEditor(activeField);
}

function onMutation(records: MutationRecord[]): void {
  for (const record of records) {
    record.addedNodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (isEditableField(node)) registerField(node as HTMLElement);
      findEditableFields(node).forEach(registerField);
    });
  }
  // A removal anywhere in the observed subtree can detach a compose editor.
  // Re-check connectivity of everything we track after each mutation batch.
  unregisterDetachedFields();
  if (records.some((record) => activeField?.contains(record.target))) noticeSilentEdit();
}

function onViewportChange(): void {
  // Reposition the container, then re-run the stored plans: the underline
  // children carry absolute pixel rects computed at render time, so resizing
  // (reflow) or an internal field scroll would otherwise leave them stale.
  repositionAll();
  redrawAll();
  repositionSuggestion();
}

/** Start observing editable fields and listening for check results. Idempotent. */
export function start(): void {
  if (started) return;
  started = true;

  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('input', onInput, true);
  document.addEventListener('click', onClick, true);
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);
  // Browser zoom (and mobile pinch zoom) fires `resize` on visualViewport even
  // when window.resize is not dispatched. Underline rects are in layout px, so
  // they must be re-measured, not merely translated, when zoom changes.
  if (typeof window !== 'undefined' && window.visualViewport) {
    visualViewportTarget = window.visualViewport;
    visualViewportTarget.addEventListener('resize', onViewportChange);
  }

  const runtime = chromeRuntime();
  if (runtime) {
    try {
      runtime.onMessage.addListener(handleMessage);
    } catch {
      /* no message bus */
    }
  }

  chromeStorageEvents()?.addListener(onStorageChanged);

  if (typeof ResizeObserver !== 'undefined') {
    fieldResizeObserver = new ResizeObserver(() => {
      if (activeField) redraw(activeField);
    });
    if (activeField) fieldResizeObserver.observe(activeField);
  }

  layoutTimer = setInterval(() => {
    noticeSilentEdit();
    refreshMoved();
    repositionSuggestion();
  }, LAYOUT_CHECK_MS);

  observer = new MutationObserver(onMutation);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });

  findEditableFields().forEach(registerField);
  const active = findEditableField(focusedElement());
  if (active) setActiveField(active);
}

/** Stop observing and remove all overlays. Idempotent. */
export function stop(): void {
  if (!started) return;
  started = false;

  document.removeEventListener('focusin', onFocusIn, true);
  document.removeEventListener('input', onInput, true);
  document.removeEventListener('click', onClick, true);
  window.removeEventListener('scroll', onViewportChange, true);
  window.removeEventListener('resize', onViewportChange);
  visualViewportTarget?.removeEventListener('resize', onViewportChange);
  visualViewportTarget = null;

  if (inputTimer !== null) {
    clearTimeout(inputTimer);
    inputTimer = null;
  }

  if (layoutTimer !== null) clearInterval(layoutTimer);
  layoutTimer = null;

  clearSuggestion();

  fieldResizeObserver?.disconnect();
  fieldResizeObserver = null;

  observer?.disconnect();
  observer = null;

  const runtime = chromeRuntime();
  if (runtime) {
    try {
      runtime.onMessage.removeListener(handleMessage);
    } catch {
      /* no message bus */
    }
  }

  chromeStorageEvents()?.removeListener(onStorageChanged);

  removeAllOverlays();
  pendingByRequest.clear();
  textByRequest.clear();
  issuesByField.clear();
  knownFields.clear();
  activeField = null;
  closedIn = null;
  sentText = null;
}
