/**
 * DOM fixtures and sample Issues for the offline local-flow e2e harness.
 * Everything here is built from local strings - no network, no model code.
 */
import type { Issue } from '@quill/core';

export interface Fixture<T extends HTMLElement = HTMLElement> {
  readonly root: HTMLElement;
  readonly editor: T;
  readonly text: string;
}

/** Mount an HTML fragment in a fresh container attached to document.body. */
export function mountFixture(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

function requireEditor<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const editor = root.querySelector<T>(selector);
  if (!editor) throw new Error(`Fixture is missing editor: ${selector}`);
  return editor;
}

/** Fixture (1): a plain textarea containing a typo. */
export function buildTextareaFixture(
  text = 'This teh quick brown fox.',
): Fixture<HTMLTextAreaElement> {
  const root = mountFixture(
    '<label for="quill-editor">Message</label><textarea id="quill-editor"></textarea>',
  );
  const editor = requireEditor<HTMLTextAreaElement>(root, '#quill-editor');
  editor.value = text;
  return { root, editor, text };
}

/** Fixture (2): a Gmail-like compose window with a contenteditable Message Body. */
export function buildGmailFixture(text = 'Hello teh world.'): Fixture<HTMLElement> {
  const root = mountFixture(
    '<div class="ark-apa-container">' +
      '<div id="quill-editor" aria-label="Message Body" contenteditable="true"></div>' +
      '</div>',
  );
  const editor = requireEditor<HTMLElement>(root, '#quill-editor');
  editor.textContent = text;
  return { root, editor, text };
}

/** Build a sample spelling Issue whose offsets slice `text` exactly. */
export function spellingIssue(text: string, word = 'teh'): Issue {
  const start = text.indexOf(word);
  if (start < 0) throw new Error(`Fixture text does not contain "${word}"`);
  return {
    ruleId: 'spelling',
    category: 'spelling',
    severity: 'error',
    title: 'Possible spelling mistake',
    message: `The word "${word}" may be misspelled.`,
    start,
    end: start + word.length,
    original: word,
    replacements: [
      { value: 'the', label: 'the' },
      { value: 'tech', label: 'tech' },
    ],
  };
}
