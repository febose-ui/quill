// A synchronous in-keystroke edit for the typing-path modules (snippet
// expansion, auto-correct). The adapter's replaceRange() is transactional and
// waits frames between selecting and applying — exactly what a button-driven
// edit needs, and exactly what continuous typing cannot tolerate: keystrokes
// that land during the settle window go INTO the transient selection and
// garble the field. This helper runs entirely within the keystroke's task:
// select, execCommand, restore the caret. Nothing can interleave.
import type { FieldAdapter } from "./types";
import type { ContentContext, FieldSessionHandle } from "../context";
import { overflows } from "./fields";
import { buildTextModel, rangeFor } from "./textModel";

/**
 * Call `handle` after each keystroke in a managed field. Slate owns its model
 * and finishes a keystroke in its own listener before re-rendering, so there
 * `handle` runs once the event has bubbled back to the window, after React has
 * written the new text to the DOM. Handling it earlier (or in a timer that
 * fires after a fast burst) edits the wrong offsets.
 */
export function onTyped(ctx: ContentContext, handle: (session: FieldSessionHandle) => void): () => void {
  let stopped = false;
  /** Our own edit emits an input event; it is not typing. */
  let applying = false;
  const run = (session: FieldSessionHandle) => {
    if (stopped || !ctx.active) return;
    applying = true;
    try { handle(session); } finally { applying = false; }
  };
  /** The managed field an input event belongs to, or null for our UI, composing and undo. */
  const sessionOf = (e: Event): FieldSessionHandle | null => {
    if (applying || !ctx.active) return null;
    if (e instanceof InputEvent && (e.isComposing || e.inputType.startsWith("history"))) return null;
    // Open shadow roots retarget input events to the host; the real target is
    // first in the composed path. Never react to Quill's own UI either way.
    const path = e.composedPath();
    if (path.some((n) => n instanceof Element && n.tagName === "QUILL-ROOT")) return null;
    const target = path.find((n) => n instanceof Element) as Element | undefined;
    const slate = target?.closest?.("[data-slate-editor]");
    return slate ? ctx.sessionFor(slate) : ctx.sessionFor(target ?? null);
  };
  const isSlate = (session: FieldSessionHandle | null) =>
    !!session?.adapter.el.matches("[data-slate-editor]");
  const onInput = (e: Event) => {
    const session = sessionOf(e);
    if (session && !isSlate(session)) run(session);
  };
  const onBubbled = (e: Event) => {
    const session = sessionOf(e);
    if (isSlate(session)) run(session!);
  };
  document.addEventListener("input", onInput, true);
  window.addEventListener("input", onBubbled);
  return () => {
    stopped = true;
    document.removeEventListener("input", onInput, true);
    window.removeEventListener("input", onBubbled);
  };
}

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
    if (overflows(el, el.value.length - (end - start) + text.length)) return false;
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
  // They track the selection asynchronously, so the event itself has to name the
  // range. It runs up to the caret, which leaves the caret where the writer had it.
  const caret = caretAfter - (text.length - (end - start));
  const model = buildTextModel(a.el);
  const typed = text + model.text.slice(end, caret);
  if (typed.includes("\n")) return false;
  const dt = new DataTransfer();
  dt.setData("text/plain", typed);
  const range = rangeFor(model, start, caret);
  const bi = new InputEvent("beforeinput", {
    bubbles: true,
    cancelable: true,
    composed: true,
    inputType: "insertReplacementText",
    data: typed,
    dataTransfer: dt,
    targetRanges: [new StaticRange(range)],
  });
  a.el.dispatchEvent(bi);
  if (bi.defaultPrevented) return true;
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
