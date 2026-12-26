/**
 * Renders a floating suggestion card for a single Issue.
 * OWNED BY ext-cards. Pure DOM - no network, no models, no AI calls.
 */
import type { Issue } from '@quill/core';
import { mountOver } from '@quill/extension/content/placement';
import type { CardHandlers } from './handlers';
import { ensureCardStyles } from './style';
import { resolveCardTheme } from './theme';

/** The literal disclosure shown wherever a rewrite would go. */
export const AI_NOT_CONNECTED = 'AI not connected';

/** A rendered card exposes close() so callers can dismiss it programmatically. */
export interface SuggestionCardElement extends HTMLElement {
  close(): void;
}

/**
 * Optional navigation context for a card. When supplied the card renders an
 * "n of N" position label plus previous/next controls. The callbacks only move
 * the displayed issue; re-checking is never triggered by navigation.
 */
export interface CardNavigation {
  /** Zero-based index of the issue currently displayed in the card. */
  currentIndex: number;
  /** Total number of issues in the current check result. */
  total: number;
  /** Move to the previous issue; omitted/disabled at the first issue. */
  onPrevious?: () => void;
  /** Move to the next issue; omitted/disabled at the last issue. */
  onNext?: () => void;
}

function makeButton(className: string, label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  return button;
}

/** Dismiss a card created by renderSuggestionCard (no-op safe on plain nodes). */
export function closeSuggestionCard(card: HTMLElement): void {
  const element = card as SuggestionCardElement;
  if (typeof element.close === 'function') {
    element.close();
  } else {
    card.remove();
  }
}

/** True when a key event comes from a control the user is actively editing. */
function isEditingTarget(target: EventTarget | null): boolean {
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true;
  }
  return target instanceof HTMLElement && target.isContentEditable;
}

/**
 * Mount a short-lived undo affordance after an accepted fix. It only appears
 * when the caller supplied `onUndo`, so a card without undo support stays calm
 * and unchanged. The toast is fixed-position, so it never shifts the page.
 */
let activeUndoToast: HTMLElement | null = null;
let abortActiveUndo: AbortController | null = null;

function dismissUndoToast(): void {
  abortActiveUndo?.abort();
  abortActiveUndo = null;
  activeUndoToast?.remove();
  activeUndoToast = null;
}

function showUndoToast(
  handlers: CardHandlers,
  value: string,
  issue: Issue,
  card: HTMLElement,
): void {
  if (!handlers.onUndo) return;
  dismissUndoToast();

  const controller = new AbortController();
  abortActiveUndo = controller;
  const toast = document.createElement('div');
  toast.className = 'quill-undo-toast';
  toast.dataset.theme = resolveCardTheme();
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  const label = document.createElement('span');
  label.textContent = `Applied “${value}”.`;
  const undo = makeButton('quill-undo-button', 'Undo');
  undo.setAttribute('aria-keyshortcuts', 'U');
  undo.addEventListener('click', () => {
    handlers.onUndo?.(value, issue);
    dismissUndoToast();
  });
  const close = makeButton('quill-undo-dismiss', '\u00d7');
  close.setAttribute('aria-label', 'Dismiss undo message');
  close.addEventListener('click', dismissUndoToast);
  toast.append(label, undo, close);
  toast.style.left = 'auto';
  toast.style.top = 'auto';
  mountOver(toast, card);
  activeUndoToast = toast;

  document.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismissUndoToast();
      } else if (event.key.toLowerCase() === 'u' && !isEditingTarget(event.target)) {
        event.preventDefault();
        handlers.onUndo?.(value, issue);
        dismissUndoToast();
      }
    },
    { signal: controller.signal },
  );
}

/**
 * Create the card DOM for `issue` and wire its buttons to `handlers`.
 * The caller is responsible for positioning the returned element near the
 * underlined issue; Escape (or the close button) removes it from the DOM.
 *
 * Keyboard map (ignored while typing in any editor):
 *   1–9 accept that suggestion, A accept the first, I ignore,
 *   E ignore everywhere, D add to dictionary, ←/→ navigate, Escape dismiss.
 */
export function renderSuggestionCard(
  issue: Issue,
  handlers: CardHandlers,
  navigation?: CardNavigation,
): HTMLElement {
  ensureCardStyles();

  const card = document.createElement('div');
  card.className = 'quill-suggestion-card';
  card.dataset.ruleId = issue.ruleId;
  card.dataset.issueStart = String(issue.start);
  card.dataset.issueEnd = String(issue.end);
  card.dataset.theme = resolveCardTheme();
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', `${issue.title} suggestion`);
  card.tabIndex = -1;
  card.style.position = 'absolute';
  card.style.pointerEvents = 'auto';

  const previouslyFocused = document.activeElement;
  const controller = new AbortController();
  const close = (): void => {
    if (controller.signal.aborted) return;
    controller.abort();
    // Return focus to whatever the user was on before the dialog appeared.
    if (
      card.contains(document.activeElement) &&
      previouslyFocused instanceof HTMLElement &&
      previouslyFocused.isConnected
    ) {
      previouslyFocused.focus();
    }
    card.remove();
  };
  Object.defineProperty(card, 'close', { value: close });
  /** Closed by the person, not by a newer result. */
  const dismiss = (): void => {
    close();
    handlers.onDismiss?.();
  };

  document.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (!card.isConnected) {
        controller.abort();
        return;
      }
      if (event.key === 'Escape') dismiss();
    },
    { signal: controller.signal },
  );

  document.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (!card.isConnected) {
        controller.abort();
        return;
      }
      if (isEditingTarget(event.target)) return;
      const cardIsActive =
        card.contains(document.activeElement) || document.activeElement === document.body;
      if (!cardIsActive) return;

      const key = event.key.toLowerCase();
      const acceptIndex = /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1;
      if (acceptIndex >= 0 && issue.replacements[acceptIndex]) {
        event.preventDefault();
        event.stopPropagation();
        const value = issue.replacements[acceptIndex]?.value;
        if (value !== undefined) {
          handlers.onAccept(value);
          showUndoToast(handlers, value, issue, card);
          close();
        }
        return;
      }
      if (key === 'a' && issue.replacements[0]) {
        event.preventDefault();
        event.stopPropagation();
        const value = issue.replacements[0].value;
        handlers.onAccept(value);
        showUndoToast(handlers, value, issue, card);
        close();
      } else if (key === 'i') {
        event.preventDefault();
        event.stopPropagation();
        handlers.onIgnore();
        close();
      } else if (key === 'e') {
        event.preventDefault();
        event.stopPropagation();
        (handlers.onIgnoreEverywhere ?? handlers.onIgnore)();
        close();
      } else if (key === 'd') {
        event.preventDefault();
        event.stopPropagation();
        handlers.onAddToDictionary();
        close();
      } else if (event.key === 'ArrowLeft' && navigation?.onPrevious) {
        event.preventDefault();
        navigation.onPrevious();
      } else if (event.key === 'ArrowRight' && navigation?.onNext) {
        event.preventDefault();
        navigation.onNext();
      }
    },
    { signal: controller.signal },
  );

  // Header: category, title and a close control.
  const header = document.createElement('div');
  header.className = 'quill-card-header';

  const category = document.createElement('span');
  category.className = 'quill-card-category';
  category.textContent = issue.category;
  header.appendChild(category);

  const title = document.createElement('strong');
  title.className = 'quill-card-title';
  title.textContent = issue.title;
  header.appendChild(title);

  if (navigation) {
    const position = document.createElement('span');
    position.className = 'quill-card-position';
    position.setAttribute('aria-live', 'polite');
    position.setAttribute('aria-label', 'Issue position');
    position.textContent = `${navigation.currentIndex + 1} of ${navigation.total}`;
    header.appendChild(position);
  }

  const closeButton = makeButton('quill-card-close', '\u00d7');
  closeButton.setAttribute('aria-label', 'Close suggestion');
  closeButton.setAttribute('aria-keyshortcuts', 'Escape');
  closeButton.addEventListener('click', dismiss);
  header.appendChild(closeButton);
  card.appendChild(header);

  if (navigation) {
    const nav = document.createElement('div');
    nav.className = 'quill-card-nav';

    const previous = makeButton('quill-card-prev', '\u2039 Previous');
    previous.setAttribute('aria-label', 'Previous issue');
    previous.setAttribute('aria-keyshortcuts', 'ArrowLeft');
    previous.disabled = navigation.currentIndex <= 0 || !navigation.onPrevious;
    previous.addEventListener('click', () => navigation.onPrevious?.());
    nav.appendChild(previous);

    const next = makeButton('quill-card-next', 'Next \u203a');
    next.setAttribute('aria-label', 'Next issue');
    next.setAttribute('aria-keyshortcuts', 'ArrowRight');
    next.disabled = navigation.currentIndex >= navigation.total - 1 || !navigation.onNext;
    next.addEventListener('click', () => navigation.onNext?.());
    nav.appendChild(next);

    card.appendChild(nav);
  }

  const message = document.createElement('p');
  message.className = 'quill-card-message';
  message.textContent = issue.message;
  card.appendChild(message);

  const original = document.createElement('code');
  original.className = 'quill-card-original';
  original.textContent = issue.original;
  card.appendChild(original);

  // One accept button per replacement; each passes its exact value.
  const replacements = document.createElement('div');
  replacements.className = 'quill-card-replacements';
  for (const [index, replacement] of issue.replacements.entries()) {
    const label = replacement.label ?? replacement.value;
    const button = makeButton('quill-card-accept', label);
    button.dataset.value = replacement.value;
    button.setAttribute('aria-label', `Accept suggestion: ${label}`);
    // Digits 1-9 are shown as keyboard shortcuts; beyond that use the button.
    if (index < 9) button.setAttribute('aria-keyshortcuts', String(index + 1));
    button.addEventListener('click', () => {
      handlers.onAccept(replacement.value);
      showUndoToast(handlers, replacement.value, issue, card);
      close();
    });
    replacements.appendChild(button);
  }
  card.appendChild(replacements);

  // Ignore / ignore-everywhere / add-to-dictionary actions.
  const actions = document.createElement('div');
  actions.className = 'quill-card-actions';

  const ignoreButton = makeButton('quill-card-ignore', 'Ignore');
  ignoreButton.setAttribute('aria-keyshortcuts', 'I');
  ignoreButton.addEventListener('click', () => {
    handlers.onIgnore();
    close();
  });
  actions.appendChild(ignoreButton);

  const everywhereButton = makeButton('quill-card-ignore-everywhere', 'Ignore everywhere');
  everywhereButton.setAttribute('aria-keyshortcuts', 'E');
  everywhereButton.addEventListener('click', () => {
    (handlers.onIgnoreEverywhere ?? handlers.onIgnore)();
    close();
  });
  actions.appendChild(everywhereButton);

  const dictionaryButton = makeButton('quill-card-add-dictionary', 'Add to dictionary');
  dictionaryButton.setAttribute('aria-keyshortcuts', 'D');
  dictionaryButton.addEventListener('click', () => {
    handlers.onAddToDictionary();
    close();
  });
  actions.appendChild(dictionaryButton);
  card.appendChild(actions);

  // Rewrite area: AI is deliberately not connected in this build.
  const rewrite = document.createElement('div');
  rewrite.className = 'quill-card-rewrite';
  rewrite.dataset.aiStatus = 'disconnected';

  const rewriteLabel = document.createElement('span');
  rewriteLabel.className = 'quill-card-rewrite-label';
  rewriteLabel.textContent = 'Rewrite';

  const rewriteStatus = document.createElement('span');
  rewriteStatus.className = 'quill-card-rewrite-status';
  rewriteStatus.textContent = AI_NOT_CONNECTED;

  rewrite.appendChild(rewriteLabel);
  rewrite.appendChild(rewriteStatus);
  card.appendChild(rewrite);

  const shortcuts = document.createElement('p');
  shortcuts.className = 'quill-card-shortcuts';
  shortcuts.textContent =
    'Keys: 1-9 accept · A first · I ignore · E everywhere · D dictionary · Esc close';
  card.appendChild(shortcuts);

  return card;
}
