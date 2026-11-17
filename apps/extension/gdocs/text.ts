/**
 * DOM readers for Google Docs. Everything here is a *read* of what the page
 * already exposes; there is no network access and no page mutation.
 *
 * Docs paints the document onto <canvas>, so the normal content-script
 * underliner has nothing to attach to. When Docs renders an accessible copy
 * of the text (annotated canvas or the legacy HTML layout) we read it;
 * otherwise the only offline text available is the selection Docs mirrors
 * into its hidden input iframe for copy/paste.
 */
import { DOCS_SELECTORS } from './selectors';

// Character classes built from code points so no invisible characters appear
// in the source and no control-character regex lint rules are tripped.
const charClass = (...codes: number[]): RegExp =>
  new RegExp(`[${String.fromCharCode(...codes)}]`, 'g');
const LINE_BREAKS = charClass(0x0b, 0x2028, 0x2029);
const NBSP = charClass(0xa0, 0x202f);
const ZERO_WIDTH = charClass(0x200b, 0x200c, 0x200d, 0x2060, 0xfeff);

/**
 * Normalise text from any Docs source into the form sent to the local checker:
 * consistent newlines, real spaces, no zero-width padding, no trailing blank.
 */
export function normalizeDocText(raw: string): string {
  return raw
    .replace(LINE_BREAKS, '\n')
    .replace(/\r\n?/g, '\n')
    .replace(NBSP, ' ')
    .replace(ZERO_WIDTH, '')
    .replace(/\s+$/, '');
}

export type DomSource = 'dom-annotated' | 'dom-legacy';
export interface DomRead {
  source: DomSource;
  text: string;
}

/**
 * Read the accessibility copy of the document, if Docs rendered one.
 * Long documents are rendered lazily, so this may cover only visible pages.
 */
export function readDomText(doc: Document): DomRead | null {
  const groups = doc.querySelectorAll(DOCS_SELECTORS.annotatedParagraph);
  if (groups.length > 0) {
    const paragraphs = Array.from(groups, (group) =>
      Array.from(
        group.querySelectorAll(DOCS_SELECTORS.annotatedRun),
        (run) => run.getAttribute('aria-label') ?? '',
      ).join(''),
    );
    const text = normalizeDocText(paragraphs.join('\n'));
    if (text) return { source: 'dom-annotated', text };
    // Selector drift: the group matched but the runs no longer carry readable
    // text. Do not return an empty annotated result - that would block the
    // legacy renderer (and the adapter's selection fallback). Fall through.
  }

  const looseRuns = doc.querySelectorAll(DOCS_SELECTORS.annotatedRunLoose);
  if (looseRuns.length > 0) {
    const paragraphs: string[] = [];
    let parent: Element | null = null;
    for (const run of Array.from(looseRuns)) {
      if (run.parentElement !== parent) {
        paragraphs.push('');
        parent = run.parentElement;
      }
      paragraphs[paragraphs.length - 1]! += run.getAttribute('aria-label') ?? '';
    }
    const text = normalizeDocText(paragraphs.join('\n'));
    if (text) return { source: 'dom-annotated', text };
  }

  const legacyParagraphs = doc.querySelectorAll(DOCS_SELECTORS.legacyParagraph);
  if (legacyParagraphs.length > 0) {
    const paragraphs = Array.from(legacyParagraphs, (paragraph) => {
      const words = paragraph.querySelectorAll(DOCS_SELECTORS.legacyWord);
      return words.length > 0
        ? Array.from(words, (word) => word.textContent ?? '').join('')
        : (paragraph.textContent ?? '');
    });
    const text = normalizeDocText(paragraphs.join('\n'));
    if (text) return { source: 'dom-legacy', text };
  }

  const legacyLines = doc.querySelectorAll(DOCS_SELECTORS.legacyLine);
  if (legacyLines.length > 0) {
    const text = normalizeDocText(
      Array.from(legacyLines, (line) => line.textContent ?? '').join('\n'),
    );
    if (text) return { source: 'dom-legacy', text };
  }

  // No strategy yielded readable text. Returning null (rather than an empty
  // annotated result) is the drift signal that lets the adapter fall back to
  // the selection mirror.
  return null;
}

/** The contenteditable Docs uses for input, inside the hidden same-origin iframe. */
export function textEventTarget(doc: Document): { doc: Document; el: HTMLElement } | null {
  const frame = doc.querySelector<HTMLIFrameElement>(DOCS_SELECTORS.textEventIframe);
  if (!frame) return null;
  let frameDoc: Document | null = null;
  try {
    frameDoc = frame.contentDocument ?? null;
  } catch {
    frameDoc = null;
  }
  if (!frameDoc) return null;
  const el = frameDoc.querySelector<HTMLElement>(DOCS_SELECTORS.textEventEditable) ?? frameDoc.body;
  return el ? { doc: frameDoc, el } : null;
}

/** Read the user's current selection from Docs' copy/paste mirror. */
export function readSelectionText(doc: Document): string | null {
  const target = textEventTarget(doc);
  if (!target) return null;
  const raw = target.el.innerText ?? target.el.textContent ?? '';
  const text = normalizeDocText(raw);
  return text.trim() ? text : null;
}
