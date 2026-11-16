/**
 * Content-script controller.
 *
 * Observes editable fields (textarea, [contenteditable], Gmail's
 * .ark-apa-container), tracks focus/input, requests local checks from the
 * background over chrome.runtime messaging, and paints the resulting issues
 * as a non-interactive overlay. It never mutates the user's text.
 *
 * The lead's bundle entry should call start() once when the script loads.
 */

import type { Issue } from '@quill/core';
import { isMessage, type Message } from '@quill/extension/shared/messages';
import { findEditableField, findEditableFields, isEditableField, readFieldText } from './fields';
import { buildDecorationPlan } from './logic';
import { redraw, removeAllOverlays, removeOverlay, repositionAll, renderPlan } from './overlay';
import { applyReplacement, showSuggestionFor } from './suggestions';

export { buildDecorationPlan, issueToRange } from './logic';
export type { Decoration, DecorationPlan, DecorationRange } from './logic';
export { findEditableField, findEditableFields, isEditableField, isGmailEditor } from './fields';
export { getOverlay, positionOverlay, redraw, removeAllOverlays, removeOverlay } from './overlay';

let started = false;
let activeField: HTMLElement | null = null;
let requestCounter = 0;
let inputTimer: ReturnType<typeof setTimeout> | null = null;

const pendingByRequest = new Map<string, HTMLElement>();
const textByRequest = new Map<string, string>();
/** Most recent checked issues per field, used to verify APPLY_REPLACEMENT edits. */
const issuesByField = new Map<HTMLElement, Issue[]>();
const knownFields = new Set<HTMLElement>();
let observer: MutationObserver | null = null;
let dismissSuggestion: (() => void) | null = null;

/** Dismiss any suggestion card from a previous result / field. */
function clearSuggestion(): void {
  if (!dismissSuggestion) return;
  dismissSuggestion();
  dismissSuggestion = null;
}

function chromeRuntime(): typeof chrome.runtime | null {
  if (typeof chrome === 'undefined' || !chrome.runtime) return null;
  return chrome.runtime;
}

function nextRequestId(): string {
  requestCounter += 1;
  return `quill-${Date.now()}-${requestCounter}`;
}

/** Ask the background to check the field's text (contract: CHECK_REQUEST). */
export function requestCheck(field: HTMLElement): void {
  const runtime = chromeRuntime();
  if (!runtime) return;

  const text = readFieldText(field);
  const requestId = nextRequestId();
  pendingByRequest.set(requestId, field);
  textByRequest.set(requestId, text);

  const message: Message = { type: 'CHECK_REQUEST', requestId, text };
  try {
    void Promise.resolve(runtime.sendMessage(message))
      .then((response: unknown) => {
        // The background replies to CHECK_REQUEST through `sendResponse`, which
        // Chrome surfaces as the value of the `sendMessage` promise. Feed that
        // value through the same path used for broadcast CHECK_RESULT messages.
        if (response !== undefined) handleMessage(response);
      })
      .catch(() => undefined);
  } catch {
    /* background not available - checks are simply skipped */
  }
}

function scheduleCheck(field: HTMLElement): void {
  if (inputTimer !== null) clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    inputTimer = null;
    requestCheck(field);
  }, 120);
}

function setActiveField(field: HTMLElement): void {
  if (activeField === field) return;
  clearSuggestion();
  if (activeField) removeOverlay(activeField);
  activeField = field;
  redraw(field);
  requestCheck(field);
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

  applyReplacement(field, message.value, issue);
}

function handleMessage(raw: unknown): void {
  if (!isMessage(raw)) return;
  const message = raw as Message;
  if (message.type === 'APPLY_REPLACEMENT') {
    applyReplacementFromMessage(message);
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

  renderPlan(field, buildDecorationPlan(text, message.issues));
  if (field === activeField && message.issues.length > 0) {
    dismissSuggestion = showSuggestionFor(field, message.issues);
  }
}

function onFocusIn(event: FocusEvent): void {
  const field = findEditableField(event.target);
  if (field) setActiveField(field);
}

function onInput(event: Event): void {
  const field = findEditableField(event.target);
  if (!field) return;
  if (field !== activeField) setActiveField(field);
  else scheduleCheck(field);
}

function registerField(field: HTMLElement): void {
  if (knownFields.has(field)) return;
  knownFields.add(field);
}

function onMutation(records: MutationRecord[]): void {
  for (const record of records) {
    record.addedNodes.forEach((node) => {
      if (!(node instanceof Element)) return;
      if (isEditableField(node)) registerField(node as HTMLElement);
      findEditableFields(node).forEach(registerField);
    });
  }
}

function onViewportChange(): void {
  repositionAll();
}

/** Start observing editable fields and listening for check results. Idempotent. */
export function start(): void {
  if (started) return;
  started = true;

  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('input', onInput, true);
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);

  const runtime = chromeRuntime();
  if (runtime) {
    try {
      runtime.onMessage.addListener(handleMessage);
    } catch {
      /* no message bus */
    }
  }

  observer = new MutationObserver(onMutation);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });

  findEditableFields().forEach(registerField);
  const active = findEditableField(document.activeElement);
  if (active) setActiveField(active);
}

/** Stop observing and remove all overlays. Idempotent. */
export function stop(): void {
  if (!started) return;
  started = false;

  document.removeEventListener('focusin', onFocusIn, true);
  document.removeEventListener('input', onInput, true);
  window.removeEventListener('scroll', onViewportChange, true);
  window.removeEventListener('resize', onViewportChange);

  if (inputTimer !== null) {
    clearTimeout(inputTimer);
    inputTimer = null;
  }

  clearSuggestion();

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

  removeAllOverlays();
  pendingByRequest.clear();
  textByRequest.clear();
  issuesByField.clear();
  knownFields.clear();
  activeField = null;
}
