// @vitest-environment happy-dom
/**
 * Keyboard-first card flow on rendered fixtures, entirely offline.
 * Covers accept-by-key, Escape, ignore-everywhere, undo after accept and the
 * dark-mode override. Each assertion below fails without the corresponding UI
 * behaviour implemented in apps/extension/cards and apps/extension/sidepanel.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import {
  applyThemePreference,
  CARD_CSS,
  createContractHandlers,
  renderSuggestionCard,
} from '@quill/extension/cards';
import { buildTextareaFixture, spellingIssue } from './fixtures';
import { createLocalFlowHarness, textareaAdapter } from './harness';

function key(name: string): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
}

afterEach(() => {
  document.body.innerHTML = '';
  document.getElementById('quill-card-styles')?.remove();
  document.documentElement.removeAttribute('data-quill-theme');
  localStorage.clear();
});

describe('keyboard-first suggestion card', () => {
  it('accepts with 1, applies the edit locally and offers undo that restores it', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const issue = spellingIssue(fixture.text);
    const applyUndo = vi.fn((value: string, target: Issue) => {
      const text = fixture.editor.value;
      fixture.editor.value =
        text.slice(0, target.start) + target.original + text.slice(target.start + value.length);
    });
    const handlers = createContractHandlers(issue, {
      send: harness.chromeMock.sendMessage,
      applyReplacement: harness.applyReplacement,
      applyUndo,
    });
    const card = renderSuggestionCard(issue, handlers);
    document.body.appendChild(card);

    key('1');

    expect(fixture.editor.value).toBe('This the quick brown fox.');
    expect(harness.chromeMock.messages).toContainEqual({
      type: 'CHECK_REQUEST',
      requestId: expect.any(String),
      text: 'This the quick brown fox.',
    });
    expect(document.body.contains(card)).toBe(false);

    const toast = document.querySelector<HTMLElement>('.quill-undo-toast');
    expect(toast?.getAttribute('role')).toBe('status');
    toast?.querySelector<HTMLButtonElement>('.quill-undo-button')?.click();
    expect(applyUndo).toHaveBeenCalledWith('the', issue);
    expect(fixture.editor.value).toBe('This teh quick brown fox.');
  });

  it('Escape dismisses without changing the text', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const card = harness.presentIssue(spellingIssue(fixture.text));

    key('Escape');

    expect(document.body.contains(card)).toBe(false);
    expect(fixture.editor.value).toBe(fixture.text);
  });

  it('E sends the dictionary-backed ignore-everywhere message', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    harness.presentIssue(spellingIssue(fixture.text));

    key('e');

    expect(harness.chromeMock.messages).toContainEqual({ type: 'ADD_WORD', word: 'teh' });
    expect(fixture.editor.value).toBe(fixture.text);
  });

  it('the card stylesheet reserves layout and honours reduced motion', () => {
    expect(CARD_CSS).toContain('contain: layout paint');
    expect(CARD_CSS).toContain('position: fixed');
    expect(CARD_CSS).toContain('@media (prefers-reduced-motion: reduce)');
    expect(document.querySelectorAll('#quill-card-styles')).toHaveLength(0);
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const card = harness.presentIssue(spellingIssue(fixture.text));
    expect(document.querySelectorAll('#quill-card-styles')).toHaveLength(1);
    expect(document.querySelectorAll('.quill-suggestion-card')).toHaveLength(1);
    expect(card.getAttribute('role')).toBe('dialog');
  });

  it('follows the theme override for dark and light cards', () => {
    const fixture = buildTextareaFixture();
    const harness = createLocalFlowHarness(textareaAdapter(fixture.editor));
    const issue = spellingIssue(fixture.text);

    applyThemePreference('dark');
    const dark = harness.presentIssue(issue);
    expect(dark.dataset.theme).toBe('dark');

    applyThemePreference('light');
    const light = renderSuggestionCard(
      issue,
      createContractHandlers(issue, { send: harness.chromeMock.sendMessage }),
    );
    document.body.appendChild(light);
    expect(light.dataset.theme).toBe('light');
  });
});
