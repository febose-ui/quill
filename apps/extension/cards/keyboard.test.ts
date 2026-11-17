// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import { createContractHandlers } from './handlers';
import type { CardHandlers } from './handlers';
import { CARD_STYLE_ID, ensureCardStyles } from './style';
import { applyThemePreference, resolveCardTheme } from './theme';
import { renderSuggestionCard as renderCard } from './renderSuggestionCard';

const issue: Issue = {
  ruleId: 'spelling',
  category: 'spelling',
  severity: 'error',
  title: 'Possible spelling mistake',
  message: 'The word "teh" may be misspelled.',
  start: 4,
  end: 7,
  original: 'teh',
  replacements: [
    { value: 'the', label: 'the' },
    { value: 'tech', label: 'tech' },
  ],
};

function handlersWithUndo() {
  return {
    onAccept: vi.fn<(value: string) => void>(),
    onIgnore: vi.fn<() => void>(),
    onIgnoreEverywhere: vi.fn<() => void>(),
    onAddToDictionary: vi.fn<() => void>(),
    onUndo: vi.fn<(value: string, target: Issue) => void>(),
  } satisfies CardHandlers;
}

function mount(handlers: CardHandlers = handlersWithUndo()): HTMLElement {
  const card = renderCard(issue, handlers);
  document.body.appendChild(card);
  return card;
}

function press(key: string, target: Element = document.body): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

afterEach(() => {
  // Close cards explicitly so their document-level shortcuts are detached.
  for (const card of document.querySelectorAll<HTMLElement>('.quill-suggestion-card')) {
    (card as HTMLElement & { close?: () => void }).close?.();
  }
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-quill-theme');
  localStorage.clear();
});

describe('card keyboard behaviour', () => {
  it('accepts the numbered suggestion without a click', () => {
    const handlers = handlersWithUndo();
    const card = mount(handlers);

    press('2');

    expect(handlers.onAccept).toHaveBeenCalledTimes(1);
    expect(handlers.onAccept).toHaveBeenCalledWith('tech');
    expect(document.body.contains(card)).toBe(false);
  });

  it('accepts the first suggestion with A', () => {
    const handlers = handlersWithUndo();
    mount(handlers);

    press('a');

    expect(handlers.onAccept).toHaveBeenCalledTimes(1);
    expect(handlers.onAccept).toHaveBeenCalledWith('the');
  });

  it('ignores with I and adds to the dictionary with D', () => {
    const ignoreHandlers = handlersWithUndo();
    mount(ignoreHandlers);
    press('i');
    expect(ignoreHandlers.onIgnore).toHaveBeenCalledTimes(1);

    const dictHandlers = handlersWithUndo();
    const second = mount(dictHandlers);
    press('d');
    expect(dictHandlers.onAddToDictionary).toHaveBeenCalledTimes(1);
    expect(document.body.contains(second)).toBe(false);
  });

  it('uses ignore-everywhere on E, falling back to plain ignore when absent', () => {
    const handlers = handlersWithUndo();
    mount(handlers);
    press('e');
    expect(handlers.onIgnoreEverywhere).toHaveBeenCalledTimes(1);
    expect(handlers.onIgnore).not.toHaveBeenCalled();

    const fallback: CardHandlers = {
      onAccept: vi.fn(),
      onIgnore: vi.fn(),
      onAddToDictionary: vi.fn(),
    };
    mount(fallback);
    press('e');
    expect(fallback.onIgnore).toHaveBeenCalledTimes(1);
  });

  it('navigates with arrow keys and exposes the shortcut hints in the DOM', () => {
    const onPrevious = vi.fn<() => void>();
    const onNext = vi.fn<() => void>();
    const card = renderCard(issue, handlersWithUndo(), {
      currentIndex: 1,
      total: 3,
      onPrevious,
      onNext,
    });
    document.body.appendChild(card);

    expect(
      card.querySelector<HTMLButtonElement>('.quill-card-prev')?.getAttribute('aria-keyshortcuts'),
    ).toBe('ArrowLeft');
    expect(card.querySelector('.quill-card-shortcuts')?.textContent).toContain('Esc close');
    press('ArrowLeft');
    press('ArrowRight');
    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('does not steal shortcuts while the user is typing in an editor', () => {
    const handlers = handlersWithUndo();
    mount(handlers);
    const editor = document.createElement('textarea');
    document.body.appendChild(editor);

    press('1', editor);
    press('i', editor);

    expect(handlers.onAccept).not.toHaveBeenCalled();
    expect(handlers.onIgnore).not.toHaveBeenCalled();
    expect(document.querySelector('.quill-suggestion-card')).not.toBeNull();
  });
});

describe('ignore everywhere and undo', () => {
  it('the ignore-everywhere button is a real button with discernible text', () => {
    const handlers = handlersWithUndo();
    const card = mount(handlers);
    const button = card.querySelector<HTMLButtonElement>('.quill-card-ignore-everywhere');

    expect(button?.tagName).toBe('BUTTON');
    expect(button?.textContent).toBe('Ignore everywhere');
    button?.click();
    expect(handlers.onIgnoreEverywhere).toHaveBeenCalledTimes(1);
  });

  it('sends rule suppression plus ADD_WORD for ignore-everywhere and an undo edit', () => {
    const send = vi.fn();
    const handlers = createContractHandlers(issue, { send });
    expect(handlers.onIgnoreEverywhere).toBeDefined();
    handlers.onIgnoreEverywhere?.();
    expect(send).toHaveBeenCalledWith({ type: 'IGNORE_RULE', ruleId: 'spelling' });
    expect(send).toHaveBeenCalledWith({ type: 'ADD_WORD', word: 'teh' });

    handlers.onUndo?.('the', issue);
    expect(send).toHaveBeenCalledWith({
      type: 'UNDO_REPLACEMENT',
      ruleId: 'spelling',
      start: 4,
      end: 7,
      value: 'teh',
    });
  });

  it('shows an undo toast after accept and restoring calls onUndo', () => {
    const handlers = handlersWithUndo();
    const card = mount(handlers);

    card.querySelector<HTMLButtonElement>('.quill-card-accept')?.click();

    const toast = document.querySelector<HTMLElement>('.quill-undo-toast');
    expect(toast?.textContent).toContain('the');
    toast?.querySelector<HTMLButtonElement>('.quill-undo-button')?.click();
    expect(handlers.onUndo).toHaveBeenCalledTimes(1);
    expect(handlers.onUndo).toHaveBeenCalledWith('the', issue);
    expect(document.querySelector('.quill-undo-toast')).toBeNull();
  });

  it('supports the U shortcut and stays hidden without undo support', () => {
    const handlers = handlersWithUndo();
    mount(handlers);
    press('a');
    press('u');
    expect(handlers.onUndo).toHaveBeenCalledTimes(1);

    const noUndo: CardHandlers = {
      onAccept: vi.fn(),
      onIgnore: vi.fn(),
      onAddToDictionary: vi.fn(),
    };
    mount(noUndo).querySelector<HTMLButtonElement>('.quill-card-accept')?.click();
    expect(document.querySelector('.quill-undo-toast')).toBeNull();
  });
});

describe('card styling and theme', () => {
  it('injects the scoped stylesheet once', () => {
    mount();
    mount();
    expect(document.querySelectorAll(`#${CARD_STYLE_ID}`)).toHaveLength(1);
    ensureCardStyles();
    expect(document.querySelectorAll(`#${CARD_STYLE_ID}`)).toHaveLength(1);
  });

  it('follows the document theme override for light and dark', () => {
    expect(applyThemePreference('dark')).toBe('dark');
    expect(document.documentElement.getAttribute('data-quill-theme')).toBe('dark');
    expect(resolveCardTheme()).toBe('dark');
    expect(mount().dataset.theme).toBe('dark');

    applyThemePreference('light');
    expect(mount().dataset.theme).toBe('light');

    applyThemePreference('system');
    expect(document.documentElement.hasAttribute('data-quill-theme')).toBe(false);
  });
});
