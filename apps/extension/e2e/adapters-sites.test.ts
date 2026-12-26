// @vitest-environment happy-dom
/**
 * Per-site adapter e2e: Gmail compose, generic contenteditable editors
 * (Notion-style / Outlook-web-style), and the Google Docs side-panel fix path.
 *
 * Every fixture is local HTML served under a stubbed hostname where relevant;
 * no signed-in session, no network, and no model code is used.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  findEditableField,
  findEditableFields,
  readFieldText,
} from '@quill/extension/content/fields';
import { findComposeEditors } from '@quill/extension/gmail/detect';
import { applyFixWithFallback, defaultDocsInputDriver } from '@quill/extension/gdocs/apply';
import type { FixPlan } from '@quill/extension/gdocs/logic';

type HappyWindow = Window & { happyDOM?: { setURL(url: string): void } };

function setUrl(url: string): void {
  (window as HappyWindow).happyDOM?.setURL(url);
}

const plan: FixPlan = {
  query: 'teh',
  queryStart: 6,
  queryEnd: 9,
  replacementText: 'the',
  occurrence: null,
  unique: true,
};

interface DocsFixture {
  frameDoc: Document;
  sink: HTMLElement;
  exec: ReturnType<typeof vi.fn>;
}

/** A Docs-like hidden input iframe with a known selection inside its sink. */
function docsFixture(sinkText: string, from: number, to: number): DocsFixture {
  document.body.innerHTML = '<iframe class="docs-texteventtarget-iframe"></iframe>';
  const frame = document.querySelector<HTMLIFrameElement>('iframe');
  if (!frame?.contentDocument) throw new Error('Docs fixture iframe has no document');
  const frameDoc = frame.contentDocument;
  frameDoc.body.innerHTML = '<div contenteditable="true" id="sink"></div>';
  const sink = frameDoc.getElementById('sink');
  if (!sink) throw new Error('Docs fixture is missing the input sink');
  sink.textContent = sinkText;
  const textNode = sink.firstChild;
  if (!textNode) throw new Error('Docs fixture sink is empty');

  const selection = frameDoc.defaultView?.getSelection();
  if (!selection) throw new Error('Selection API unavailable in the fixture frame');
  const range = frameDoc.createRange();
  range.setStart(textNode, from);
  range.setEnd(textNode, to);
  selection.removeAllRanges();
  selection.addRange(range);

  const exec = vi.fn((_command: string, _showUI?: boolean, value?: string): boolean => {
    sink.textContent = value ?? '';
    return true;
  });
  Object.defineProperty(frameDoc, 'execCommand', { configurable: true, value: exec });
  return { frameDoc, sink, exec };
}

beforeEach(() => {
  document.body.innerHTML = '';
  setUrl('http://localhost/');
});

afterEach(() => {
  document.body.innerHTML = '';
  setUrl('http://localhost/');
  vi.restoreAllMocks();
});

describe('Gmail compose adapter', () => {
  it('does not treat a non-editable compose marker as a usable editor', () => {
    document.body.innerHTML = '<div class="ark-apa-container"><span>Read-only preview</span></div>';

    expect(findComposeEditors()).toEqual([]);
  });

  it('does not treat a static Message Body label as a usable editor', () => {
    document.body.innerHTML = '<div aria-label="Message Body">Plain text, not editable</div>';

    expect(findComposeEditors()).toEqual([]);
  });

  it('still prefers the marked editable body over sibling recipient chips', () => {
    setUrl('https://mail.google.com/mail/u/0/#compose');
    document.body.innerHTML =
      '<div class="ark-apa-container">' +
      '<div contenteditable="true" aria-label="To">to@example.com</div>' +
      '<div contenteditable="true" role="textbox" aria-multiline="true" aria-label="Message Body">' +
      'Body text</div>' +
      '</div>';

    const editors = findComposeEditors();
    expect(editors).toHaveLength(1);
    expect(editors[0]?.getAttribute('aria-label')).toBe('Message Body');
  });
});

describe('generic contenteditable adapters', () => {
  it('resolves Notion-style and Outlook-style editors to their outer editable root', () => {
    document.body.innerHTML =
      '<div id="notion" role="textbox" contenteditable="true">' +
      '<div data-block="1">Paragraph <strong>one</strong></div>' +
      '<div data-block="2">Paragraph two</div>' +
      '</div>' +
      '<div id="outlook" role="textbox" aria-multiline="true" aria-label="Message body" ' +
      'contenteditable="true">Outlook body</div>';
    const notion = document.getElementById('notion') as HTMLElement;
    const outlook = document.getElementById('outlook') as HTMLElement;
    const inner = notion.querySelector('strong') as HTMLElement;

    const fields = findEditableFields();
    expect(fields).toContain(notion);
    expect(fields).toContain(outlook);
    expect(findEditableField(inner)).toBe(notion);
    expect(readFieldText(notion)).toBe('Paragraph one\nParagraph two');
    expect(readFieldText(outlook)).toBe('Outlook body');
  });
});

describe('Google Docs fix adapter', () => {
  it('refuses a synthetic insert when the current selection is not the planned query', () => {
    const { frameDoc, sink, exec } = docsFixture('unrelated words', 0, 9);

    expect(defaultDocsInputDriver(plan, document)).toBe(false);
    expect(exec).not.toHaveBeenCalled();
    expect(sink.textContent).toBe('unrelated words');
    expect(frameDoc.defaultView?.getSelection()?.toString()).toBe('unrelated');
  });

  it('inserts through Docs input path only when the selected text matches the issue', () => {
    const { sink, exec } = docsFixture('teh', 0, 3);

    expect(defaultDocsInputDriver(plan, document)).toBe(true);
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith('insertText', false, 'the');
    expect(sink.textContent).toBe('the');
  });

  it('falls back to copy-and-paste (never blind typing) when the guard blocks', async () => {
    const { sink, exec } = docsFixture('other text', 0, 5);
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };

    const result = await applyFixWithFallback({
      doc: document,
      plan,
      replacement: 'the',
      clipboard,
    });

    expect(result).toEqual({ applied: false, copied: true, text: 'the' });
    expect(exec).not.toHaveBeenCalled();
    expect(clipboard.writeText).toHaveBeenCalledWith('the');
    expect(sink.textContent).toBe('other text');
  });
});
