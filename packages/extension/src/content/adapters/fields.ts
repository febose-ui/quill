import type { FieldAdapter, FieldKind, Offsets } from "./types";
import { TextMirror } from "./mirror";
import { buildTextModel, offsetOf, rangeFor, rectsFor, type TextModel } from "./textModel";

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

/** The field Quill should manage for an element that received focus, or null. */
export function editableRoot(target: Element | null): HTMLElement | null {
  if (!target || !(target instanceof HTMLElement)) return null;
  if (target instanceof HTMLTextAreaElement) {
    return target.readOnly || target.disabled || isExcluded(target) ? null : target;
  }
  if (target instanceof HTMLInputElement) {
    const t = (target.getAttribute("type") ?? "").toLowerCase();
    if (!TEXT_INPUT_TYPES.has(t) || target.readOnly || target.disabled || isExcluded(target)) return null;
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

class ValueFieldAdapter implements FieldAdapter {
  readonly kind: FieldKind;
  text = "";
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
    if (start < 0 || end > before.length || start > end) return false;
    const expected = before.slice(0, start) + text + before.slice(end);
    const keepScroll = this.el.scrollTop;
    this.select(start, end);
    // 1) execCommand keeps native undo and fires beforeinput/input like typing does.
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch { ok = false; }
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

  rangeRects(start: number, end: number): DOMRect[] {
    return rectsFor(this.model, start, end);
  }

  /** Re-read and check whether `text` now sits at `start` (and something actually changed). */
  private matches(start: number, text: string, before: string): boolean {
    this.read();
    const now = this.text;
    if (now === before) return false;
    const norm = (s: string) => s.replace(/\u00a0/g, " ");
    // Multi-line inserts can be represented differently by the editor (paragraphs vs <br>),
    // so compare the first line only for those.
    const want = norm(text).split("\n")[0];
    return norm(now).slice(start, start + want.length) === want;
  }

  async replaceRange(start: number, end: number, text: string): Promise<boolean> {
    this.read();
    const before = this.text;
    if (start < 0 || end > before.length || start > end) return false;
    this.select(start, end);
    // Let the editor observe the selection (Slate/Lexical sync it on selectionchange).
    await tick();
    await nextFrame();
    // Re-assert the selection in case the editor normalised it.
    this.select(start, end);

    const multiline = text.includes("\n");

    // 1) beforeinput: editors that own their model (Slate, Lexical, ...) handle and cancel it.
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    const bi = new InputEvent("beforeinput", {
      bubbles: true, cancelable: true, composed: true,
      inputType: multiline ? "insertFromPaste" : "insertReplacementText",
      data: multiline ? null : text,
      dataTransfer: dt,
    });
    const target = (this.domSelection()?.anchorNode?.parentElement ?? this.el) as HTMLElement;
    target.dispatchEvent(bi);
    if (bi.defaultPrevented) {
      await tick();
      await nextFrame();
      if (this.matches(start, text, before)) return true;
      // The editor swallowed the event but did nothing; if the text is unchanged, try the next strategy.
      if (this.text !== before) return false;
      this.select(start, end);
    }

    // 2) execCommand: native editing, native undo; ProseMirror/Draft/Quill read the DOM mutation.
    let ok = false;
    try {
      if (!multiline) ok = document.execCommand("insertText", false, text);
      else {
        ok = document.execCommand("insertText", false, "");
        const lines = text.split("\n");
        lines.forEach((line, i) => {
          if (i > 0) document.execCommand("insertParagraph");
          if (line) document.execCommand("insertText", false, line);
        });
      }
    } catch { ok = false; }
    await tick();
    if (ok && this.matches(start, text, before)) return true;
    if (this.text !== before) return this.matches(start, text, before);

    // 3) Synthetic paste: most rich editors implement paste themselves.
    this.select(start, end);
    const pdt = new DataTransfer();
    pdt.setData("text/plain", text);
    const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true, composed: true, clipboardData: pdt });
    target.dispatchEvent(paste);
    await tick();
    await nextFrame();
    if (this.matches(start, text, before)) return true;
    if (this.text !== before) return false;

    // 4) Last resort for plain contenteditable: edit the DOM directly through the Range API.
    const r = rangeFor(this.model, start, end);
    r.deleteContents();
    if (text) r.insertNode(document.createTextNode(text));
    this.el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }));
    await tick();
    return this.matches(start, text, before);
  }

  destroy() { /* nothing to free */ }
}

export function createAdapter(el: HTMLElement, mirrorHost: HTMLElement): FieldAdapter {
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return new ValueFieldAdapter(el, mirrorHost);
  return new EditableFieldAdapter(el);
}
