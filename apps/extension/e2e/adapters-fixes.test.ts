// @vitest-environment happy-dom
/**
 * Accepted-fix e2e for every editable adapter: plain textarea, Gmail-style
 * contenteditable, Notion-style nested blocks, and a long document.
 *
 * The contract under test: an Accept may only touch the exact [start, end)
 * window whose `original` still matches, must keep the surrounding DOM/text
 * byte-for-byte intact (no corruption on long or nested documents), must leave
 * the caret/selection at the adjusted position, and must go through the
 * browser's native insert command when one exists so native undo is preserved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Issue } from '@quill/core';
import { applyReplacement } from '@quill/extension/content/suggestions';
import { readFieldText } from '@quill/extension/content/fields';

interface Point {
  node: Text;
  offset: number;
}

function issue(start: number, end: number, original: string): Issue {
  return {
    ruleId: 'spelling',
    category: 'spelling',
    severity: 'error',
    title: 'Possible spelling mistake',
    message: `Check "${original}"`,
    start,
    end,
    original,
    replacements: [{ value: 'the', label: 'the' }],
  };
}

function makeTextarea(value = 'The teh cat'): HTMLTextAreaElement {
  const textarea = document.createElement('textarea');
  textarea.value = value;
  document.body.appendChild(textarea);
  return textarea;
}

function makeContentEditable(html: string): HTMLElement {
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.innerHTML = html;
  document.body.appendChild(editor);
  return editor;
}

/**
 * Every text node under `root` in document order. happy-dom's TreeWalker does
 * not descend into nested elements, so collect them explicitly.
 */
function textNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      nodes.push(node as Text);
      return;
    }
    node.childNodes.forEach(visit);
  };
  visit(root);
  return nodes;
}

/** Absolute offset -> text node + offset (independent of the production code). */
function pointAt(root: Node, target: number): Point | null {
  let consumed = 0;
  for (const node of textNodes(root)) {
    const length = node.textContent?.length ?? 0;
    if (consumed + length >= target) {
      return { node, offset: Math.max(0, Math.min(length, target - consumed)) };
    }
    consumed += length;
  }
  return null;
}

/** Text node + offset -> absolute offset inside `root`. */
function absoluteOffset(root: HTMLElement, container: Node, offset: number): number {
  let total = 0;
  for (const node of textNodes(root)) {
    if (node === container) return total + offset;
    total += node.textContent?.length ?? 0;
  }
  return total + offset;
}

function setDomSelection(root: HTMLElement, start: number, end = start): void {
  const from = pointAt(root, start);
  const to = pointAt(root, end);
  if (!from || !to) throw new Error('Fixture has no text node at the requested offset');
  const range = document.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  const selection = window.getSelection();
  if (!selection) throw new Error('Selection API unavailable');
  selection.removeAllRanges();
  selection.addRange(range);
}

function getDomSelection(root: HTMLElement): { start: number; end: number } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return {
    start: absoluteOffset(root, range.startContainer, range.startOffset),
    end: absoluteOffset(root, range.endContainer, range.endOffset),
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  Reflect.deleteProperty(document, 'execCommand');
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('plain textarea fixes', () => {
  it('refuses to touch text whose original no longer matches', () => {
    const textarea = makeTextarea();
    textarea.value = 'The wrong cat';
    textarea.setSelectionRange(5, 5);

    expect(applyReplacement(textarea, 'the', issue(4, 7, 'teh'))).toBe(false);
    expect(textarea.value).toBe('The wrong cat');
    expect(textarea.selectionStart).toBe(5);
  });

  it('keeps the caret at the same absolute position after a length-neutral fix', () => {
    const textarea = makeTextarea();
    textarea.setSelectionRange(8, 8);

    expect(applyReplacement(textarea, 'the', issue(4, 7, 'teh'))).toBe(true);
    expect(textarea.value).toBe('The the cat');
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([8, 8]);
  });

  it('shifts a caret after the fix by the length delta', () => {
    const textarea = makeTextarea();
    textarea.setSelectionRange(10, 10);

    // 'teh' (3) -> 'thorough' (8): +5 characters before the caret.
    expect(applyReplacement(textarea, 'thorough', issue(4, 7, 'teh'))).toBe(true);
    expect(textarea.value).toBe('The thorough cat');
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([15, 15]);
  });

  it('preserves a non-collapsed selection that sits on the fixed word', () => {
    const textarea = makeTextarea('teh recieve teh');
    textarea.setSelectionRange(12, 15);

    expect(applyReplacement(textarea, 'the', issue(12, 15, 'teh'))).toBe(true);
    expect(textarea.value).toBe('teh recieve the');
    expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([12, 15]);
  });

  it('uses the native insert command (undo stack) when the browser provides one', () => {
    const textarea = makeTextarea();
    let inputs = 0;
    textarea.addEventListener('input', () => {
      inputs += 1;
    });
    const exec = vi.fn((_command: string, _showUI?: boolean, _value?: string): boolean => {
      // A browser that implements execCommand('insertText') edits once and
      // fires input itself; it also records the edit on the native undo stack.
      textarea.value = 'The the cat';
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });

    expect(applyReplacement(textarea, 'the', issue(4, 7, 'teh'))).toBe(true);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith('insertText', false, 'the');
    expect(textarea.value).toBe('The the cat');
    expect(inputs).toBe(1); // no second, synthetic input event on the native path
  });
});

describe('contenteditable fixes (Gmail, Notion-style, Outlook-style)', () => {
  it('keeps the caret at the adjusted offset and fires exactly one input event', () => {
    const editor = makeContentEditable('hello teh world');
    setDomSelection(editor, 13, 13);
    let inputs = 0;
    editor.addEventListener('input', () => {
      inputs += 1;
    });

    expect(applyReplacement(editor, 'thorough', issue(6, 9, 'teh'))).toBe(true);
    expect(editor.textContent).toBe('hello thorough world');
    expect(getDomSelection(editor)).toEqual({ start: 18, end: 18 });
    expect(inputs).toBe(1);
  });

  it('replaces inside a nested block without flattening the surrounding DOM', () => {
    const editor = makeContentEditable(
      '<div data-block="1">Hello <span>teh</span> world</div>' +
        '<div data-block="2">Second <b>teh</b> word.</div>',
    );
    const original = editor.textContent ?? '';
    setDomSelection(editor, 12, 12);

    expect(applyReplacement(editor, 'the', issue(6, 9, 'teh'))).toBe(true);

    expect(editor.textContent).toBe(original.replace('teh', 'the'));
    expect(editor.querySelectorAll('[data-block]')).toHaveLength(2);
    expect(editor.querySelector('[data-block="1"] span')?.textContent).toBe('the');
    expect(editor.querySelector('[data-block="2"] b')?.textContent).toBe('teh');
    expect([...editor.childNodes].every((node) => node.nodeType !== Node.TEXT_NODE)).toBe(true);
    expect(getDomSelection(editor)).toEqual({ start: 12, end: 12 });
  });

  it('does not corrupt structure when an issue spans two block elements', () => {
    const editor = makeContentEditable(
      '<div data-block="a">Hello teh</div><div data-block="b">world tail</div>',
    );
    const original = editor.textContent ?? '';
    // The checker sees a line break between blocks, so an issue may cross a
    // boundary. Replacing it must not drop or re-parent either block's text.
    const crossBoundary = issue(6, 11, 'teh\nw');

    expect(applyReplacement(editor, 'the', crossBoundary)).toBe(true);

    expect(editor.textContent).toBe(original.slice(0, 6) + 'the' + original.slice(10));
    expect(editor.querySelectorAll('[data-block]')).toHaveLength(2);
    expect([...editor.childNodes].every((node) => node.nodeType !== Node.TEXT_NODE)).toBe(true);
    expect(editor.querySelector('[data-block="a"]')?.textContent).toBe('Hello the');
    expect(editor.querySelector('[data-block="b"]')?.textContent).toBe('orld tail');
  });

  it('leaves a long document byte-for-byte intact apart from the accepted fix', () => {
    const count = 400;
    let html = '';
    for (let i = 0; i < count; i += 1) {
      html += `<div data-block="${i}">Paragraph ${i} with teh word.</div>`;
    }
    const editor = makeContentEditable(html);
    const original = editor.textContent ?? '';
    const marker = '.\nParagraph 399';
    const start = readFieldText(editor).indexOf(marker);
    expect(start).toBeGreaterThan(0);

    const replacement = '. Paragraph ';
    // Offsets below count characters of textContent, which has no line breaks.
    const removed = marker.replace('\n', '');
    const at = original.indexOf(removed);
    const delta = replacement.length - removed.length;
    setDomSelection(editor, original.length - 3, original.length - 3);
    expect(applyReplacement(editor, replacement, issue(start, start + marker.length, marker))).toBe(
      true,
    );

    expect(editor.textContent).toBe(
      original.slice(0, at) + replacement + original.slice(at + removed.length),
    );
    expect(editor.querySelectorAll('[data-block]')).toHaveLength(count);
    expect([...editor.childNodes].every((node) => node.nodeType !== Node.TEXT_NODE)).toBe(true);
    // The caret moves with the replacement's length delta near the end.
    expect(getDomSelection(editor)).toEqual({
      start: original.length - 3 + delta,
      end: original.length - 3 + delta,
    });
  });

  it('does nothing when a contenteditable issue original has drifted', () => {
    const editor = makeContentEditable('hello teh world');
    editor.textContent = 'hello XYZ world';

    expect(applyReplacement(editor, 'the', issue(6, 9, 'teh'))).toBe(false);
    expect(editor.textContent).toBe('hello XYZ world');
  });
});
