/**
 * Renders a floating suggestion card for a single Issue.
 * OWNED BY ext-cards. Pure DOM - no network, no models, no AI calls.
 */
import type { Issue } from '@quill/core';
import type { CardHandlers } from './handlers';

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

/**
 * Create the card DOM for `issue` and wire its buttons to `handlers`.
 * The caller is responsible for positioning the returned element near the
 * underlined issue; Escape (or the close button) removes it from the DOM.
 */
export function renderSuggestionCard(
  issue: Issue,
  handlers: CardHandlers,
  navigation?: CardNavigation,
): HTMLElement {
  const card = document.createElement('div');
  card.className = 'quill-suggestion-card';
  card.dataset.ruleId = issue.ruleId;
  card.dataset.issueStart = String(issue.start);
  card.dataset.issueEnd = String(issue.end);
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', `${issue.title} suggestion`);
  card.style.position = 'absolute';
  card.style.pointerEvents = 'auto';

  const controller = new AbortController();
  const close = (): void => {
    if (controller.signal.aborted) return;
    controller.abort();
    card.remove();
  };
  Object.defineProperty(card, 'close', { value: close });

  document.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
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
  closeButton.addEventListener('click', close);
  header.appendChild(closeButton);
  card.appendChild(header);

  if (navigation) {
    const nav = document.createElement('div');
    nav.className = 'quill-card-nav';

    const previous = makeButton('quill-card-prev', '\u2039 Previous');
    previous.setAttribute('aria-label', 'Previous issue');
    previous.disabled = navigation.currentIndex <= 0 || !navigation.onPrevious;
    previous.addEventListener('click', () => navigation.onPrevious?.());
    nav.appendChild(previous);

    const next = makeButton('quill-card-next', 'Next \u203a');
    next.setAttribute('aria-label', 'Next issue');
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
  for (const replacement of issue.replacements) {
    const label = replacement.label ?? replacement.value;
    const button = makeButton('quill-card-accept', label);
    button.dataset.value = replacement.value;
    button.setAttribute('aria-label', `Accept suggestion: ${label}`);
    button.addEventListener('click', () => {
      handlers.onAccept(replacement.value);
      close();
    });
    replacements.appendChild(button);
  }
  card.appendChild(replacements);

  // Ignore / add-to-dictionary actions.
  const actions = document.createElement('div');
  actions.className = 'quill-card-actions';

  const ignoreButton = makeButton('quill-card-ignore', 'Ignore');
  ignoreButton.addEventListener('click', () => {
    handlers.onIgnore();
    close();
  });
  actions.appendChild(ignoreButton);

  const dictionaryButton = makeButton('quill-card-add-dictionary', 'Add to dictionary');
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

  return card;
}
