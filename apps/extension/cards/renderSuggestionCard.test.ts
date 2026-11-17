// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import {
  AI_NOT_CONNECTED,
  closeSuggestionCard,
  renderSuggestionCard,
} from './renderSuggestionCard';
import type { CardHandlers } from './handlers';

const spellingIssue: Issue = {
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

function makeHandlers() {
  return {
    onAccept: vi.fn<(value: string) => void>(),
    onIgnore: vi.fn<() => void>(),
    onAddToDictionary: vi.fn<() => void>(),
  } satisfies CardHandlers;
}

function mount(issue: Issue, handlers: CardHandlers): HTMLElement {
  const card = renderSuggestionCard(issue, handlers);
  document.body.appendChild(card);
  return card;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('renderSuggestionCard', () => {
  it('renders the issue details and the "AI not connected" disclosure', () => {
    const card = mount(spellingIssue, makeHandlers());

    expect(card.className).toContain('quill-suggestion-card');
    expect(card.dataset.ruleId).toBe('spelling');
    expect(card.dataset.issueStart).toBe('4');
    expect(card.dataset.issueEnd).toBe('7');
    expect(card.querySelector('.quill-card-title')?.textContent).toBe(spellingIssue.title);
    expect(card.querySelector('.quill-card-message')?.textContent).toBe(spellingIssue.message);
    expect(card.querySelector('.quill-card-original')?.textContent).toBe('teh');
    expect(card.querySelectorAll('.quill-card-accept')).toHaveLength(2);
    expect(card.textContent).toContain(AI_NOT_CONNECTED);
    expect(card.textContent).toContain('AI not connected');
  });

  it('passes the chosen replacement value to onAccept', () => {
    const handlers = makeHandlers();
    const card = mount(spellingIssue, handlers);

    const buttons = card.querySelectorAll<HTMLButtonElement>('.quill-card-accept');
    buttons[0]?.click();

    expect(handlers.onAccept).toHaveBeenCalledTimes(1);
    expect(handlers.onAccept).toHaveBeenCalledWith('the');
  });

  it('passes the second replacement value to onAccept', () => {
    const handlers = makeHandlers();
    const card = mount(spellingIssue, handlers);

    const buttons = card.querySelectorAll<HTMLButtonElement>('.quill-card-accept');
    buttons[1]?.click();

    expect(handlers.onAccept).toHaveBeenCalledWith('tech');
  });

  it('fires onIgnore when Ignore is clicked', () => {
    const handlers = makeHandlers();
    const card = mount(spellingIssue, handlers);

    card.querySelector<HTMLButtonElement>('.quill-card-ignore')?.click();

    expect(handlers.onIgnore).toHaveBeenCalledTimes(1);
    expect(handlers.onAccept).not.toHaveBeenCalled();
    expect(handlers.onAddToDictionary).not.toHaveBeenCalled();
  });

  it('fires onAddToDictionary when Add to dictionary is clicked', () => {
    const handlers = makeHandlers();
    const card = mount(spellingIssue, handlers);

    card.querySelector<HTMLButtonElement>('.quill-card-add-dictionary')?.click();

    expect(handlers.onAddToDictionary).toHaveBeenCalledTimes(1);
    expect(handlers.onAccept).not.toHaveBeenCalled();
    expect(handlers.onIgnore).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const card = mount(spellingIssue, makeHandlers());
    expect(document.body.contains(card)).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(document.body.contains(card)).toBe(false);
  });

  it('closes on the close button and is safe to close twice', () => {
    const card = mount(spellingIssue, makeHandlers());

    card.querySelector<HTMLButtonElement>('.quill-card-close')?.click();
    expect(document.body.contains(card)).toBe(false);

    expect(() => closeSuggestionCard(card)).not.toThrow();
  });

  it('still offers ignore and dictionary actions when there are no replacements', () => {
    const noFix: Issue = { ...spellingIssue, replacements: [] };
    const card = mount(noFix, makeHandlers());

    expect(card.querySelectorAll('.quill-card-accept')).toHaveLength(0);
    expect(card.querySelector('.quill-card-ignore')).not.toBeNull();
    expect(card.querySelector('.quill-card-add-dictionary')).not.toBeNull();
    expect(card.textContent).toContain(AI_NOT_CONNECTED);
  });

  it('renders no navigation UI without a navigation argument', () => {
    const card = mount(spellingIssue, makeHandlers());

    expect(card.querySelector('.quill-card-position')).toBeNull();
    expect(card.querySelector('.quill-card-prev')).toBeNull();
    expect(card.querySelector('.quill-card-next')).toBeNull();
  });

  it('renders an "n of N" label and previous/next controls when navigation is supplied', () => {
    const handlers = makeHandlers();
    const onPrevious = vi.fn<() => void>();
    const onNext = vi.fn<() => void>();
    const card = renderSuggestionCard(spellingIssue, handlers, {
      currentIndex: 1,
      total: 3,
      onPrevious,
      onNext,
    });
    document.body.appendChild(card);

    expect(card.querySelector('.quill-card-position')?.textContent).toBe('2 of 3');
    const previous = card.querySelector<HTMLButtonElement>('.quill-card-prev');
    const next = card.querySelector<HTMLButtonElement>('.quill-card-next');
    expect(previous?.disabled).toBe(false);
    expect(next?.disabled).toBe(false);

    previous?.click();
    next?.click();
    expect(onPrevious).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    // Navigation controls do not fire any issue action.
    expect(handlers.onAccept).not.toHaveBeenCalled();
    expect(handlers.onIgnore).not.toHaveBeenCalled();
    expect(handlers.onAddToDictionary).not.toHaveBeenCalled();
  });

  it('disables previous on the first issue and next on the last issue', () => {
    const first = renderSuggestionCard(spellingIssue, makeHandlers(), {
      currentIndex: 0,
      total: 3,
      onPrevious: () => undefined,
      onNext: () => undefined,
    });
    expect(first.querySelector<HTMLButtonElement>('.quill-card-prev')?.disabled).toBe(true);
    expect(first.querySelector<HTMLButtonElement>('.quill-card-next')?.disabled).toBe(false);

    const last = renderSuggestionCard(spellingIssue, makeHandlers(), {
      currentIndex: 2,
      total: 3,
      onPrevious: () => undefined,
      onNext: () => undefined,
    });
    expect(last.querySelector<HTMLButtonElement>('.quill-card-prev')?.disabled).toBe(false);
    expect(last.querySelector<HTMLButtonElement>('.quill-card-next')?.disabled).toBe(true);

    // A single issue shows "1 of 1" with both controls disabled.
    const only = renderSuggestionCard(spellingIssue, makeHandlers(), {
      currentIndex: 0,
      total: 1,
      onPrevious: () => undefined,
      onNext: () => undefined,
    });
    expect(only.querySelector('.quill-card-position')?.textContent).toBe('1 of 1');
    expect(only.querySelector<HTMLButtonElement>('.quill-card-prev')?.disabled).toBe(true);
    expect(only.querySelector<HTMLButtonElement>('.quill-card-next')?.disabled).toBe(true);
  });
});
