// A synchronous in-keystroke edit for the typing-path modules (snippet
// expansion, auto-correct). The adapter's replaceRange() is transactional and
// waits frames between selecting and applying — exactly what a button-driven
// edit needs, and exactly what continuous typing cannot tolerate: keystrokes
// that land during the settle window go INTO the transient selection and
// garble the field. This helper runs entirely within the keystroke's task:
// select, execCommand, restore the caret. Nothing can interleave.
import type { FieldAdapter } from "./types";

/**
 * Replace [start,end) with `text` and place the caret at `caretAfter`, all
 * synchronously. Native undo works (execCommand). Contenteditable editors
 * that own their model get the same synthetic beforeinput the adapter sends,
 * which they handle synchronously; plain contenteditables take the
 * execCommand path directly. Returns false when the edit could not be made
 * synchronously (multi-line text in a rich field — the caller should fall
 * back to the adapter's transactional replaceRange).
 */
export function quickEdit(a: FieldAdapter, start: number, end: number, text: string, caretAfter: number): boolean {
  if (a.kind === "input" || a.kind === "textarea") {
    const el = a.el as HTMLInputElement | HTMLTextAreaElement;
    try {
      el.setSelectionRange(start, end);
    } catch {
      return false;
    }
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch {
      ok = false;
    }
    try {
      el.setSelectionRange(caretAfter, caretAfter);
    } catch { /* field lost focus mid-edit */ }
    return ok;
  }

  // Rich field: single-line only. Framework editors (Slate, Lexical) own the
  // model and handle beforeinput themselves; DOM-readers (ProseMirror, Draft)
  // accept the execCommand mutation.
  if (text.includes("\n")) return false;
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  const bi = new InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    composed: true,
    inputType: "insertReplacementText",
    data: text,
    dataTransfer: dt,
  });
  a.el.dispatchEvent(bi);
  if (bi.defaultPrevented) {
    try { a.select(caretAfter, caretAfter); } catch { /* selection not restorable */ }
    return true;
  }
  try {
    a.select(start, end);
  } catch {
    return false;
  }
  let ok = false;
  try {
    ok = document.execCommand("insertText", false, text);
  } catch {
    ok = false;
  }
  if (ok) {
    try { a.select(caretAfter, caretAfter); } catch { /* selection not restorable */ }
  }
  return ok;
}
