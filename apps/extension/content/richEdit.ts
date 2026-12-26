/**
 * Replacing words in a rich editor in a real browser. Slate, Lexical and
 * Draft.js keep their own copy of the text and of the cursor: an edit made
 * before they have seen the new selection lands on other words, and one made to
 * the page behind their back never reaches the text they send.
 */

import { focusedElement, selectionAround } from './fields';
import { plainSpaces, readDomText, textPointAt } from './fieldText';

/** Non-breaking spaces and line breaks vary with how the editor writes the edit. */
const comparable = (text: string): string => plainSpaces(text).replace(/\n+/g, '\n').trim();

/** Let the editor handle events and draw. A hidden tab draws nothing, so do not wait for it. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => {
      const timer = setTimeout(resolve, 100);
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
    }, 0);
  });
}

function select(field: HTMLElement, start: number, end: number): boolean {
  const content = readDomText(field);
  const from = textPointAt(content, start);
  const to = textPointAt(content, end);
  const selection = selectionAround(field);
  if (!from || !to || !selection) return false;
  if (!field.contains(focusedElement())) field.focus({ preventScroll: true });
  const range = field.ownerDocument.createRange();
  range.setStart(from.node, from.offset);
  range.setEnd(to.node, to.offset);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

function selectedElement(field: HTMLElement): HTMLElement {
  const parent = selectionAround(field)?.anchorNode?.parentElement;
  return parent && field.contains(parent) ? parent : field;
}

function withText(value: string): DataTransfer {
  const data = new DataTransfer();
  data.setData('text/plain', value);
  return data;
}

/** The event a spelling correction from the browser's own menu sends. True when the editor takes the edit over. */
function offerCorrection(field: HTMLElement, value: string): boolean {
  return !selectedElement(field).dispatchEvent(
    new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      composed: true,
      inputType: value ? 'insertReplacementText' : 'deleteContentBackward',
      data: value && !value.includes('\n') ? value : null,
      dataTransfer: value ? withText(value) : null,
    }),
  );
}

function offerPaste(field: HTMLElement, value: string): boolean {
  return !selectedElement(field).dispatchEvent(
    new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      composed: true,
      clipboardData: withText(value),
    }),
  );
}

/**
 * Replace [start, end) of `before`, the field's text. Resolves to whether the
 * field now reads as wanted, or to null when nothing took the edit and the page
 * is free to be changed directly.
 */
export async function replaceInEditor(
  field: HTMLElement,
  before: string,
  start: number,
  end: number,
  value: string,
): Promise<boolean | null> {
  const wanted = comparable(before.slice(0, start) + value + before.slice(end));
  /** Null while the text is still as it was. */
  const result = async (): Promise<boolean | null> => {
    await settle();
    const now = readDomText(field).text;
    if (now === before) return null;
    return comparable(now) === wanted;
  };

  if (readDomText(field).text !== before || !select(field, start, end)) return false;
  await settle();
  // Typing meanwhile moves the words these offsets point at.
  if (readDomText(field).text !== before || !select(field, start, end)) return false;

  if (offerCorrection(field, value)) {
    const done = await result();
    if (done !== null || !value) return done ?? false;
    // The editor refused, and its page is not ours to change; most take a paste.
    select(field, start, end);
    return offerPaste(field, value) ? ((await result()) ?? false) : false;
  }

  if (value.includes('\n') && offerPaste(field, value)) {
    const done = await result();
    if (done !== null) return done;
    select(field, start, end);
  }

  field.ownerDocument.execCommand(value ? 'insertText' : 'delete', false, value);
  return result();
}
