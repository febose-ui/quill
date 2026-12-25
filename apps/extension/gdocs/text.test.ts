// @vitest-environment happy-dom
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { normalizeDocText, readDomText, readSelectionText, textEventTarget } from './text';

function makeDoc(): Document {
  return new Window({
    settings: { enableIframePageLoading: true },
    url: 'https://docs.google.com/document/d/TEST/edit',
  }).document as unknown as Document;
}

describe('normalizeDocText', () => {
  it('unifies line breaks, spaces and zero-width padding', () => {
    expect(normalizeDocText('a\u000bb\r\nc\u00a0d\u200be\u200c   ')).toBe('a\nb\nc de');
  });
});

describe('readDomText', () => {
  it('reads annotated canvas runs in aria-labels', () => {
    const doc = makeDoc();
    doc.body.innerHTML = `
      <div class="kix-canvas-tile-content">
        <svg><g role="paragraph">
          <rect aria-label="Teh quick"></rect><rect aria-label=" brown fox"></rect>
        </g></svg>
      </div>`;
    expect(readDomText(doc)).toEqual({ source: 'dom-annotated', text: 'Teh quick brown fox' });
  });

  it('joins annotated paragraphs with newlines', () => {
    const doc = makeDoc();
    doc.body.innerHTML = `
      <div class="kix-canvas-tile-content"><svg>
        <g role="paragraph"><rect aria-label="One"></rect></g>
        <g role="paragraph"><rect aria-label="Two"></rect></g>
      </svg></div>`;
    expect(readDomText(doc)?.text).toBe('One\nTwo');
  });

  it('groups loose annotated runs by their parent', () => {
    const doc = makeDoc();
    doc.body.innerHTML = `
      <div class="kix-canvas-tile-content">
        <svg><rect aria-label="A"></rect><rect aria-label="B"></rect></svg>
        <svg><rect aria-label="C"></rect></svg>
      </div>`;
    expect(readDomText(doc)?.text).toBe('AB\nC');
  });

  it('reads the legacy HTML renderer', () => {
    const doc = makeDoc();
    doc.body.innerHTML = `
      <div class="kix-paragraphrenderer">
        <span class="kix-wordhtmlgenerator-word-node">Hel</span><span class="kix-wordhtmlgenerator-word-node">lo</span>
      </div>
      <div class="kix-paragraphrenderer">World</div>`;
    expect(readDomText(doc)).toEqual({ source: 'dom-legacy', text: 'Hello\nWorld' });
  });

  it('falls through drifted annotated runs to the legacy renderer', () => {
    const doc = makeDoc();
    doc.body.innerHTML = `
      <div class="kix-canvas-tile-content"><svg><g role="paragraph"><rect></rect></g></svg></div>
      <div class="kix-paragraphrenderer">Hello world</div>`;
    expect(readDomText(doc)).toEqual({ source: 'dom-legacy', text: 'Hello world' });
  });

  it('returns null (a drift signal) when annotated selectors match but text is unreadable', () => {
    const doc = makeDoc();
    doc.body.innerHTML = `
      <div class="kix-canvas-tile-content"><svg><g role="paragraph"><rect></rect></g></svg></div>`;
    expect(readDomText(doc)).toBeNull();
  });

  it('falls through drifted loose runs to a legacy line', () => {
    const doc = makeDoc();
    doc.body.innerHTML = `
      <div class="kix-canvas-tile-content"><svg><rect></rect></svg></div>
      <div class="kix-lineview">Legacy line</div>`;
    expect(readDomText(doc)).toEqual({ source: 'dom-legacy', text: 'Legacy line' });
  });

  it('returns null when Docs exposed no accessible text', () => {
    expect(readDomText(makeDoc())).toBeNull();
  });
});

describe('selection mirror', () => {
  it('reads the selection from Docs hidden input iframe', () => {
    const doc = makeDoc();
    doc.body.innerHTML = '<iframe class="docs-texteventtarget-iframe"></iframe>';
    const frame = doc.querySelector('iframe')!;
    frame.contentDocument!.body.innerHTML = '<div contenteditable="true">teh selected text</div>';

    expect(textEventTarget(doc)?.el.textContent).toBe('teh selected text');
    expect(readSelectionText(doc)).toBe('teh selected text');
  });

  it('returns null with no iframe or an empty mirror', () => {
    expect(readSelectionText(makeDoc())).toBeNull();
    const doc = makeDoc();
    doc.body.innerHTML = '<iframe class="docs-texteventtarget-iframe"></iframe>';
    expect(readSelectionText(doc)).toBeNull();
  });
});
