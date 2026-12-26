import type { ApplyStrategy, FieldAdapter, FieldKind, Offsets } from "./types";
import { TextMirror } from "./mirror";
import { buildTextModel, offsetOf, rangeFor, rectsFor, styleCuts, touchesAtomic, type TextModel } from "./textModel";

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Elements Quill should never attach to (code editors, opted-out fields, ...). */
export function isExcluded(el: HTMLElement): boolean {
  if (el.closest('[data-gramm="false"],[data-quill="off"],[data-enable-grammarly="false"]')) return true;
  if (el.closest(".cm-editor,.CodeMirror,.monaco-editor,.ace_editor,.ql-code-block,pre[contenteditable]")) return true;
  if (el.getAttribute("spellcheck") === "false" && el.getAttribute("data-quill") !== "on") {
    // Sites switch spellcheck off on code-ish and token-ish inputs; respect that for single-line inputs only.
    if (el instanceof HTMLInputElement) return true;
  }
  if (el.getAttribute("aria-readonly") === "true") return true;
  return false;
}

const TEXT_INPUT_TYPES = new Set(["", "text", "search"]);

/** Whether the page currently lets nobody edit this field (read-only, or disabled while it sends). */
export function isLocked(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.readOnly || el.matches(":disabled");
  return !el.isContentEditable;
}

/** The field Quill should manage for an element that received focus, or null. */
export function editableRoot(target: Element | null): HTMLElement | null {
  if (!target || !(target instanceof HTMLElement)) return null;
  if (target instanceof HTMLTextAreaElement) {
    return isLocked(target) || isExcluded(target) ? null : target;
  }
  if (target instanceof HTMLInputElement) {
    const t = (target.getAttribute("type") ?? "").toLowerCase();
    if (!TEXT_INPUT_TYPES.has(t) || isLocked(target) || isExcluded(target)) return null;
    // Very short single-line inputs (search boxes in toolbars) are not worth underlining.
    if (target.clientWidth > 0 && target.clientWidth < 120) return null;
    return target;
  }
  if (target.isContentEditable) {
    // Walk up to the editing host (the outermost contenteditable element).
    let host: HTMLElement = target;
    while (host.parentElement && host.parentElement.isContentEditable) host = host.parentElement;
    if (host === document.body && document.designMode !== "on" && !host.hasAttribute("contenteditable")) return null;
    return isExcluded(host) ? null : host;
  }
  return null;
}

// ------------------------------------------------------------------ <textarea> / <input>

/** The browser would silently cut an insertion that takes the field past its maxlength. */
export const overflows = (el: HTMLTextAreaElement | HTMLInputElement, length: number) =>
  el.maxLength >= 0 && length > el.maxLength && length > el.value.length;

class ValueFieldAdapter implements FieldAdapter {
  readonly kind: FieldKind;
  text = "";
  lastStrategy: ApplyStrategy | null = null;
  private mirror: TextMirror;

  constructor(readonly el: HTMLTextAreaElement | HTMLInputElement, mirrorHost: HTMLElement) {
    this.kind = el instanceof HTMLTextAreaElement ? "textarea" : "input";
    this.mirror = new TextMirror(el, mirrorHost);
    this.read();
  }

  read(): string {
    this.text = this.el.value;
    return this.text;
  }

  getSelection(): Offsets | null {
    const root = this.el.getRootNode() as Document | ShadowRoot;
    if (root.activeElement !== this.el) return null;
    const { selectionStart: s, selectionEnd: e } = this.el;
    return s === null || e === null ? null : { start: s, end: e };
  }

  select(start: number, end: number) {
    if (document.activeElement !== this.el) this.el.focus({ preventScroll: true });
    this.el.setSelectionRange(start, end);
  }

  rangeRects(start: number, end: number): DOMRect[] {
    return this.mirror.rects(this.text, start, end);
  }

  async replaceRange(start: number, end: number, text: string): Promise<boolean> {
    const before = this.el.value;
    if (isLocked(this.el) || start < 0 || end > before.length || start > end) return false;
    const expected = before.slice(0, start) + text + before.slice(end);
    if (overflows(this.el, expected.length)) return false;
    const keepScroll = this.el.scrollTop;
    this.lastStrategy = null;
    this.select(start, end);
    // 1) execCommand keeps native undo and fires beforeinput/input like typing does.
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch { ok = false; }
    this.lastStrategy = "execCommand";
    if (!ok || this.el.value !== expected) {
      if (this.el.value !== before && this.el.value !== expected) {
        // Something unexpected changed the field; do not stack a second edit on top.
        this.read();
        return this.el.value.slice(start, start + text.length) === text;
      }
      if (this.el.value === before) {
        // 2) Fallback: native value setter + InputEvent. Uses the prototype setter so
        // React's value tracker sees a change and fires onChange.
        const proto = this.el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        this.lastStrategy = "setter";
        this.el.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertReplacementText", data: text }));
        if (setter) setter.call(this.el, expected); else this.el.value = expected;
        this.el.setSelectionRange(start + text.length, start + text.length);
        this.el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }));
        this.el.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    if (Math.abs(this.el.scrollTop - keepScroll) > 1 && this.kind === "textarea") this.el.scrollTop = keepScroll;
    await tick();
    this.read();
    return this.text.slice(start, start + text.length) === text;
  }

  destroy() {
    this.mirror.destroy();
  }
}

// ------------------------------------------------------------------ contenteditable

class EditableFieldAdapter implements FieldAdapter {
  readonly kind: FieldKind = "contenteditable";
  text = "";
  model: TextModel;

  constructor(readonly el: HTMLElement) {
    this.model = buildTextModel(el);
    this.text = this.model.text;
  }

  read(): string {
    this.model = buildTextModel(this.el);
    this.text = this.model.text;
    return this.text;
  }

  private domSelection(): Selection | null {
    // Chromium exposes getSelection() on shadow roots (non-standard) for editors inside shadow DOM.
    const root = this.el.getRootNode() as { getSelection?: () => Selection | null };
    if (root !== document && typeof root.getSelection === "function") return root.getSelection();
    return window.getSelection();
  }

  getSelection(): Offsets | null {
    const sel = this.domSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const r = sel.getRangeAt(0);
    if (!this.el.contains(r.startContainer) || !this.el.contains(r.endContainer)) return null;
    const a = offsetOf(this.model, r.startContainer, r.startOffset);
    const b = offsetOf(this.model, r.endContainer, r.endOffset);
    if (a === null || b === null) return null;
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }

  select(start: number, end: number) {
    if (!this.el.contains(document.activeElement) && document.activeElement !== this.el) this.el.focus({ preventScroll: true });
    const sel = this.domSelection();
    if (!sel) return;
    const r = rangeFor(this.model, start, end);
    sel.removeAllRanges();
    sel.addRange(r);
  }

  touchesFixed(start: number, end: number): boolean {
    return touchesAtomic(this.model, start, end);
  }

  styleCuts(start: number, end: number): number[] | null {
    return styleCuts(this.model, start, end);
  }

  rangeRects(start: number, end: number): DOMRect[] {
    return rectsFor(this.model, start, end);
  }

  /** Strategy that applied the last replaceRange() (diagnostics and tests). */
  lastStrategy: ApplyStrategy | null = null;

  private async settle() {
    await tick();
    await nextFrame();
  }

  /** Re-read and classify the field against the text we want and the text we had. */
  private outcome(want: string, before: string): "ok" | "unchanged" | "wrong" {
    this.read();
    const norm = (s: string) => s.replace(/\u00a0/g, " ");
    const now = norm(this.text);
    if (now === norm(want)) return "ok";
    if (now === norm(before)) return "unchanged";
    return "wrong";
  }

  private dispatchPaste(target: HTMLElement, text: string): ClipboardEvent {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, composed: true, clipboardData: dt });
    target.dispatchEvent(ev);
    return ev;
  }

  private target(): HTMLElement {
    const n = this.domSelection()?.anchorNode;
    const el = n ? (n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement) : n.parentElement) : null;
    return el && this.el.contains(el) ? el : this.el;
  }

  async replaceRange(start: number, end: number, text: string): Promise<boolean> {
    this.read();
    const before = this.text;
    this.lastStrategy = null;
    if (isLocked(this.el) || start < 0 || end > before.length || start > end) return false;
    if (before.slice(start, end) === text) return true;
    const want = before.slice(0, start) + text + before.slice(end);
    const multiline = text.includes("\n");
    const done = (strategy: ApplyStrategy, ok: boolean) => { this.lastStrategy = strategy; return ok; };

    this.select(start, end);
    // Let the editor observe the selection (Slate/Lexical sync it on selectionchange).
    await this.settle();
    // Typing or a co-author may have changed the text meanwhile: these offsets would hit other words.
    if (this.read() !== before) return done("declined", false);
    // Re-assert the selection in case the editor normalised it.
    this.select(start, end);
    const target = this.target();

    // 1) beforeinput: editors that own their model (Slate, Lexical, Quill 2, CKEditor 5...)
    //    handle it and cancel it. insertReplacementText carries the text in a DataTransfer
    //    (as Chrome's spellchecker does), which Lexical and Slate insert line by line, so it
    //    also covers multi-line text. Deletions use deleteContentBackward: an empty
    //    replacement is a no-op for both, and a backward delete of an expanded selection
    //    removes exactly the selection.
    const dt = new DataTransfer();
    if (text) dt.setData("text/plain", text);
    const bi = new InputEvent("beforeinput", {
      bubbles: true, cancelable: true, composed: true,
      inputType: text ? "insertReplacementText" : "deleteContentBackward",
      data: text && !multiline ? text : null,
      dataTransfer: text ? dt : null,
    });
    target.dispatchEvent(bi);
    if (bi.defaultPrevented) {
      await this.settle();
      const r = this.outcome(want, before);
      if (r !== "unchanged") return done("beforeinput", r === "ok");
      // The editor owns its model and declined this edit. Never mutate its DOM behind
      // its back (Slate would diverge from its model); offer it a paste instead, which
      // such editors implement themselves.
      if (!text) return done("declined", false);
      this.select(start, end);
      const pe = this.dispatchPaste(this.target(), text);
      if (!pe.defaultPrevented) return done("declined", false);
      await this.settle();
      return done("paste", this.outcome(want, before) === "ok");
    }

    // 2) Multi-line text: a synthetic paste first. Editors that read the DOM (Draft.js,
    //    ProseMirror) build their own blocks from it; DOM-level insertParagraph would
    //    create elements they don't know about (Draft drops lines).
    if (multiline) {
      const pe = this.dispatchPaste(target, text);
      if (pe.defaultPrevented) {
        await this.settle();
        const r = this.outcome(want, before);
        if (r !== "unchanged") return done("paste", r === "ok");
        this.select(start, end);
      }
    }

    // 3) execCommand: native editing, native undo; ProseMirror/Draft/Quill read the DOM mutation.
    try {
      if (!text) document.execCommand("delete", false);
      else if (!multiline) document.execCommand("insertText", false, text);
      else {
        const lines = text.split("\n");
        document.execCommand("insertText", false, lines[0]);
        for (const line of lines.slice(1)) {
          document.execCommand("insertParagraph");
          if (line) document.execCommand("insertText", false, line);
        }
      }
    } catch { /* outcome() below decides */ }
    await this.settle();
    {
      const r = this.outcome(want, before);
      if (r !== "unchanged") return done("execCommand", r === "ok");
    }

    // 4) Synthetic paste (single-line): some rich editors only implement paste.
    if (!multiline && text) {
      this.select(start, end);
      const pe = this.dispatchPaste(this.target(), text);
      if (pe.defaultPrevented) {
        await this.settle();
        const r = this.outcome(want, before);
        if (r !== "unchanged") return done("paste", r === "ok");
      }
    }

    // 5) Last resort for plain contenteditable: edit the DOM directly through the Range API
    //    (no native undo entry; the page sees an input event).
    this.read();
    const range = rangeFor(this.model, start, end);
    range.deleteContents();
    if (text) {
      const frag = document.createDocumentFragment();
      text.split("\n").forEach((line, i) => {
        if (i > 0) frag.appendChild(document.createElement("br"));
        if (line) frag.appendChild(document.createTextNode(line));
      });
      range.insertNode(frag);
    }
    this.el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: multiline ? null : text }));
    await tick();
    return done("range", this.outcome(want, before) === "ok");
  }

  destroy() { /* nothing to free */ }
}

export function createAdapter(el: HTMLElement, mirrorHost: HTMLElement): FieldAdapter {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return new ValueFieldAdapter(el, mirrorHost);
  return new EditableFieldAdapter(el);
}
