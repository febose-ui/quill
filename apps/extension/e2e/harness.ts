/**
 * Local-flow integration harness.
 *
 * Wires a real suggestion card (from the cards subsystem) and the local
 * message contract together against an editor fixture, entirely offline. It
 * deliberately does NOT import the content or background scripts, which other
 * agents own; the small editor adapter below stands in for the content layer.
 */
import { vi } from 'vitest';
import type { Issue } from '@quill/core';
import type { Message } from '@quill/extension/shared/messages';
import { createContractHandlers, renderSuggestionCard } from '@quill/extension/cards';
import { installMockChrome, type MockChrome } from './mockChrome';

/** Minimal read/write view of an editor fixture. */
export interface EditorAdapter {
  readonly element: HTMLElement;
  getText(): string;
  setText(text: string): void;
}

/** Adapter for fixture (1): a plain textarea. */
export function textareaAdapter(element: HTMLTextAreaElement): EditorAdapter {
  return {
    element,
    getText: () => element.value,
    setText: (text) => {
      element.value = text;
    },
  };
}

/** Adapter for fixture (2): a Gmail-like contenteditable Message Body. */
export function contentEditableAdapter(element: HTMLElement): EditorAdapter {
  return {
    element,
    getText: () => element.textContent ?? '',
    setText: (text) => {
      element.textContent = text;
    },
  };
}

export interface LocalFlowHarness {
  readonly editor: EditorAdapter;
  readonly chromeMock: MockChrome;
  /** Callback the card uses to apply a replacement to the fixture editor. */
  readonly applyReplacement: (value: string, issue: Issue) => void;
  /** Render a card for `issue` into the document and wire its handlers. */
  presentIssue(issue: Issue): HTMLElement;
}

/**
 * Build a harness around one editor fixture.
 *
 * Card handlers are created with only an `applyReplacement` callback, so
 * Ignore / Add-to-dictionary go through the real default sender and land in
 * the mocked chrome.runtime.sendMessage. Accept is a local edit (the message
 * contract has no "apply replacement" message); the harness applies it to the
 * fixture editor and simulates the content layer's follow-up CHECK_REQUEST
 * through the same message channel.
 */
export function createLocalFlowHarness(editor: EditorAdapter): LocalFlowHarness {
  const chromeMock = installMockChrome();
  let requestSeq = 0;

  const applyReplacement = vi.fn((value: string, issue: Issue): void => {
    const before = editor.getText();
    const after = before.slice(0, issue.start) + value + before.slice(issue.end);
    editor.setText(after);

    const message: Message = {
      type: 'CHECK_REQUEST',
      requestId: `e2e-${++requestSeq}`,
      text: after,
    };
    chromeMock.sendMessage(message);
  });

  return {
    editor,
    chromeMock,
    applyReplacement,
    presentIssue(issue: Issue): HTMLElement {
      const handlers = createContractHandlers(issue, { applyReplacement });
      const card = renderSuggestionCard(issue, handlers);
      document.body.appendChild(card);
      return card;
    },
  };
}
