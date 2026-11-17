// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { Issue } from '@quill/core';
import { DEFAULT_SETTINGS, type Message } from '@quill/extension/shared/messages';
import { applyThemePreference, QUILL_THEME_KEY } from '@quill/extension/cards/theme';
import { sampleGoals, sampleInsights, sampleIssues } from './fixtures';
import type { SendMessage } from './messages';
import { createSidepanelStore } from './store';
import { renderSidepanel } from './ui';

function setup(issues: Issue[] = sampleIssues) {
  const sent: Message[] = [];
  const send: SendMessage = async (message) => {
    sent.push(message);
    switch (message.type) {
      case 'CHECK_REQUEST':
        return { type: 'CHECK_RESULT', requestId: message.requestId, issues };
      case 'INSIGHTS_REQUEST':
        return {
          type: 'INSIGHTS_RESULT',
          requestId: message.requestId,
          insights: sampleInsights,
        };
      case 'GET_SETTINGS':
        return {
          type: 'SETTINGS_RESULT',
          settings: { ...DEFAULT_SETTINGS, goals: sampleGoals },
        };
      default:
        return undefined;
    }
  };
  const store = createSidepanelStore({ send, initialGoals: sampleGoals });
  store.handleMessage({ type: 'CHECK_RESULT', requestId: 'setup', issues });
  const root = document.createElement('div');
  document.body.append(root);
  const unsubscribe = renderSidepanel(root, store);
  return {
    root,
    store,
    sent,
    cleanup: () => {
      unsubscribe();
      store.dispose();
      root.remove();
    },
  };
}

function must<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element: ${selector}`);
  return el;
}

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('data-quill-theme');
  localStorage.clear();
});

describe('sidepanel ignore everywhere and undo (store)', () => {
  it('ignoreIssueEverywhere adds the word and removes every matching issue', () => {
    const duplicate: Issue = { ...sampleIssues[1]!, start: 40, end: 47 };
    const { store, sent, cleanup } = setup([...sampleIssues, duplicate]);

    store.ignoreIssueEverywhere(sampleIssues[1]!);

    expect(sent).toContainEqual({ type: 'IGNORE_RULE', ruleId: sampleIssues[1]!.ruleId });
    expect(sent).toContainEqual({ type: 'ADD_WORD', word: 'recieve' });
    expect(store.getState().issues).toHaveLength(2);
    cleanup();
  });

  it('restoreIssue reinserts at the old index and sends the reversed edit', () => {
    const { store, sent, cleanup } = setup();
    const issue = sampleIssues[1]!;
    store.acceptIssue(issue, 'receive');
    expect(store.getState().issues).toHaveLength(2);

    store.restoreIssue(issue, 'receive', 1);

    expect(sent).toContainEqual({
      type: 'UNDO_REPLACEMENT',
      ruleId: issue.ruleId,
      start: issue.start,
      end: issue.start + 'receive'.length,
      value: 'recieve',
    });
    expect(store.getState().issues[1]).toBe(issue);
    cleanup();
  });
});

describe('sidepanel issue-card actions', () => {
  it('renders a real Ignore everywhere button and removes all matching cards', async () => {
    const duplicate: Issue = { ...sampleIssues[1]!, start: 40, end: 47 };
    const { root, store, sent, cleanup } = setup([...sampleIssues, duplicate]);
    store.handleMessage({
      type: 'CHECK_RESULT',
      requestId: 'r1',
      issues: [...sampleIssues, duplicate],
    });

    const button = must<HTMLButtonElement>(
      root,
      '.quill-issue-card .quill-issue-ignore-everywhere',
    );
    expect(button.tagName).toBe('BUTTON');
    expect(button.textContent).toBe('Ignore everywhere');
    button.click();
    await Promise.resolve();

    expect(sent).toContainEqual({ type: 'ADD_WORD', word: 'recieve' });
    expect(root.querySelectorAll('.quill-issue-card')).toHaveLength(2);
    cleanup();
  });

  it('keeps the undo bar in the DOM (reserved space) and fills it after Accept', () => {
    const { root, store, cleanup } = setup();
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });

    const bar = must<HTMLElement>(root, '#quill-undo-bar');
    expect(bar.classList.contains('is-empty')).toBe(true);

    must<HTMLButtonElement>(root, '.quill-issue-accept').click();
    expect(bar.classList.contains('is-empty')).toBe(false);
    expect(must(root, '#quill-undo-text').textContent).toContain('receive');

    must<HTMLButtonElement>(root, '#quill-undo-button').click();
    expect(bar.classList.contains('is-empty')).toBe(true);
    expect(store.getState().issues).toHaveLength(3);
    cleanup();
  });

  it('supports A/I/E/U shortcuts on a focused card without touching editor typing', () => {
    const { root, store, cleanup } = setup();
    store.handleMessage({ type: 'CHECK_RESULT', requestId: 'r1', issues: sampleIssues });

    const card = must<HTMLElement>(root, '.quill-issue-card');
    card.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }));
    expect(store.getState().issues).toHaveLength(2);

    const nextCard = must<HTMLElement>(root, '.quill-issue-card');
    nextCard.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(must(root, '#quill-undo-bar').classList.contains('is-empty')).toBe(false);
    must(root, '#quill-undo-bar').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'u', bubbles: true }),
    );
    expect(store.getState().issues).toHaveLength(2);
    cleanup();
  });
});

describe('sidepanel theme override', () => {
  it('the theme select writes a local override onto the document', () => {
    const { root, cleanup } = setup();
    const select = must<HTMLSelectElement>(root, '#quill-theme');
    expect(select.options.length).toBe(3);

    select.value = 'dark';
    select.dispatchEvent(new Event('change'));
    expect(document.documentElement.getAttribute('data-quill-theme')).toBe('dark');
    expect(localStorage.getItem(QUILL_THEME_KEY)).toBe('dark');

    select.value = 'system';
    select.dispatchEvent(new Event('change'));
    expect(document.documentElement.hasAttribute('data-quill-theme')).toBe(false);
    applyThemePreference('system');
    cleanup();
  });
});
