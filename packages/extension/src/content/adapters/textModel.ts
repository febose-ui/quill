// Flattens a contenteditable subtree into a plain string plus a map from string
// offsets back to DOM positions. Block boundaries and <br> become "\n" so the
// engine sees sentences and paragraphs the way the user sees them: one "\n"
// per visual line break, never two for one boundary.
//
// Rules (they match what Chromium draws, which is what the user reads):
//  - Entering or leaving a block element ends the current line, once; boundaries
//    with nothing in between collapse, and leading/trailing boundaries vanish.
//  - A <br> followed by content in its block is a line break.
//  - A <br> that is the last thing in its block only keeps the line box open:
//    after text it adds nothing (`<p>Hi<br></p>` is one line); on an otherwise
//    empty line it IS that empty line (`<div><br></div>` in Gmail, `<p><br></p>`
//    in ProseMirror/Lexical/Quill.js, Draft's `<br data-text>`).
//  - Empty lines at the very end are dropped (they hold no text to check).
//  - Caret placeholders (text nodes made only of U+FEFF / U+200B, e.g. Slate's
//    zero-width spans) and source-formatting whitespace between blocks are not text.
//  - contenteditable=false islands (mentions, chips) are text, flagged `atomic`.

export type DomPoint = { node: Node; offset: number };
export type TextSeg = { kind: "text"; node: Text; start: number; end: number; atomic: boolean };
export type BreakSeg = {
  kind: "break"; start: number; end: number;
  /** Node just before the break, if any. */
  after: Node | null;
  /** DOM position of the break: DOM points at or after it map to offsets after the "\n". */
  at: DomPoint;
  /** For the break that ends an empty line drawn by a placeholder <br>: that <br>. */
  br: Element | null;
};
export type Seg = TextSeg | BreakSeg;

export type TextModel = { text: string; segs: Seg[]; root: HTMLElement };

const BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DETAILS", "DIALOG", "DIV", "DL", "DT", "FIELDSET",
  "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HGROUP", "HR",
  "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE", "TBODY", "THEAD", "TFOOT", "TR",
  "TD", "TH", "UL", "CAPTION",
]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "BUTTON", "IFRAME", "OBJECT", "VIDEO", "AUDIO", "CANVAS", "SVG", "MATH", "IMG"]);

const PLACEHOLDER_TEXT = /^[﻿​]+$/;
const FORMATTING_WS = /^[ \t\n\r\f]+$/;

export function isBlock(el: Element): boolean {
  return BLOCK_TAGS.has(el.tagName.toUpperCase());
}

function isSkipped(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName.toUpperCase())) return true;
  if ((el as HTMLElement).hidden) return true;
  const ceFalse = el.getAttribute("contenteditable") === "false";
  if (el.getAttribute("aria-hidden") === "true" && ceFalse) return true;
  // Placeholder text rendered inside the editable (Slate; some custom editors).
  if (el.hasAttribute("data-slate-placeholder") || (ceFalse && el.hasAttribute("data-placeholder"))) return true;
  // Our own UI, should it ever be inserted into a page subtree.
  if (el.tagName === "QUILL-ROOT" || el.hasAttribute("data-quill-ui")) return true;
  return false;
}

/** True when nothing with content follows `node` inside its block (or the root). */
function lastInBlock(node: Node, root: Node): boolean {
  for (let n: Node = node; n !== root; n = n.parentNode!) {
    for (let s = n.nextSibling; s; s = s.nextSibling) {
      if (s.nodeType === Node.TEXT_NODE) {
        const d = (s as Text).data;
        if (d.length && !PLACEHOLDER_TEXT.test(d)) return false;
      } else if (s.nodeType === Node.ELEMENT_NODE) {
        const e = s as Element;
        if (isSkipped(e)) continue;
        if (isBlock(e)) return true;
        if (e.tagName === "BR" || (e.textContent ?? "").replace(/[﻿​]/g, "").length) return false;
      }
    }
    const p = n.parentNode;
    if (!p || p === root || (p.nodeType === Node.ELEMENT_NODE && isBlock(p as Element))) return true;
  }
  return true;
}

/** Whitespace-only text between blocks that HTML collapses away (source formatting). */
function isFormattingWhitespace(t: Text): boolean {
  if (!FORMATTING_WS.test(t.data)) return false;
  const edgeOk = (s: Node | null) => !s || (s.nodeType === Node.ELEMENT_NODE && isBlock(s as Element));
  if (!edgeOk(t.previousSibling) || !edgeOk(t.nextSibling)) return false;
  const p = t.parentElement;
  if (!p) return true;
  const ws = getComputedStyle(p).whiteSpace;
  return !(ws.startsWith("pre") || ws === "break-spaces");
}

const pointBefore = (n: Node): DomPoint => {
  const p = n.parentNode!;
  return { node: p, offset: Array.prototype.indexOf.call(p.childNodes, n) };
};
const pointAfter = (n: Node): DomPoint => {
  const b = pointBefore(n);
  return { node: b.node, offset: b.offset + 1 };
};

export function buildTextModel(root: HTMLElement): TextModel {
  const segs: Seg[] = [];
  const parts: string[] = [];
  let len = 0;
  let lastChar = "";
  let lastNode: Node | null = null;
  /** A block boundary was crossed since the last emitted content; where it was first crossed. */
  let pending: DomPoint | null = null;
  /** Empty lines (placeholder <br>s) waiting for content after them. */
  let emptyLines: Element[] = [];

  const emit = (at: DomPoint, br: Element | null) => {
    segs.push({ kind: "break", start: len, end: len + 1, after: lastNode, at, br });
    parts.push("\n");
    len += 1;
    lastChar = "\n";
  };
  /** Called right before content (text or a line-breaking <br>) is emitted. */
  const flush = () => {
    if (pending) {
      if (len > 0 && lastChar !== "\n") emit(pending, null);
      pending = null;
    }
    for (const br of emptyLines) emit(pointAfter(br), br);
    emptyLines = [];
  };
  const boundary = (at: DomPoint) => { if (!pending) pending = at; };

  const walk = (node: Node, atomic: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node as Text;
      const data = t.data;
      if (!data.length || PLACEHOLDER_TEXT.test(data) || isFormattingWhitespace(t)) return;
      flush();
      // NBSP is shown as a space; keep length identical so offsets stay 1:1.
      const shown = data.replace(/ /g, " ");
      segs.push({ kind: "text", node: t, start: len, end: len + data.length, atomic });
      parts.push(shown);
      len += data.length;
      lastChar = shown.charAt(shown.length - 1);
      lastNode = t;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el !== root && isSkipped(el)) return;
    if (el.tagName === "BR") {
      if (!lastInBlock(el, root)) {
        flush();
        emit(pointAfter(el), null);
      } else if (pending || len === 0 || lastChar === "\n" || emptyLines.length) {
        // Placeholder <br> on an empty line: the line exists once something follows it.
        emptyLines.push(el);
      }
      lastNode = el;
      return;
    }
    const block = el !== root && isBlock(el);
    const childAtomic = atomic || (el !== root && el.getAttribute("contenteditable") === "false");
    if (block) boundary({ node: el, offset: 0 });
    for (let c = el.firstChild; c; c = c.nextSibling) walk(c, childAtomic);
    if (block) boundary(pointAfter(el));
  };
  walk(root, false);
  return { text: parts.join(""), segs, root };
}

/**
 * DOM point for a string offset. `bias` picks the side at boundaries:
 * "forward" prefers the start of the following text (use for range starts),
 * "backward" the end of the preceding text (use for range ends). Neither ever
 * jumps across a line break, and an offset on an empty line maps into that line.
 */
export function pointAt(m: TextModel, offset: number, bias: "forward" | "backward"): DomPoint {
  const segs = m.segs;
  const hasText = segs.some((s) => s.kind === "text");
  if (!hasText) {
    const firstBr = segs.find((s): s is BreakSeg => s.kind === "break" && !!s.br);
    return firstBr && offset <= firstBr.start ? pointBefore(firstBr.br!) : { node: m.root, offset: 0 };
  }
  if (bias === "forward") {
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.kind === "break") {
        if (s.start === offset) {
          // An empty line: drawn by a placeholder <br>, or between two line breaks (a<br><br>b).
          if (s.br) return pointBefore(s.br);
          const prev = segs[i - 1];
          if (prev && prev.kind === "break") return prev.at;
        }
        continue;
      }
      if (offset < s.end) return { node: s.node, offset: Math.max(0, offset - s.start) };
      if (offset === s.end) {
        const next = segs[i + 1];
        if (!next || next.kind === "break") return { node: s.node, offset: s.end - s.start };
      }
    }
    const last = [...segs].reverse().find((s): s is TextSeg => s.kind === "text")!;
    return { node: last.node, offset: last.node.data.length };
  }
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    if (s.kind === "break") {
      if (s.end === offset) {
        const next = segs[i + 1];
        if (next && next.kind === "text") return { node: next.node, offset: 0 };
        if (next && next.kind === "break" && next.br) return pointBefore(next.br);
        return s.at;
      }
      continue;
    }
    if (offset > s.start) return { node: s.node, offset: Math.min(s.end, offset) - s.start };
    if (offset === s.start) {
      const prev = segs[i - 1];
      if (!prev || prev.kind === "break") return { node: s.node, offset: 0 };
    }
  }
  const first = segs.find((s): s is TextSeg => s.kind === "text")!;
  return { node: first.node, offset: 0 };
}

export function rangeFor(m: TextModel, start: number, end: number): Range {
  const r = document.createRange();
  const a = pointAt(m, start, "forward");
  const b = start === end ? a : pointAt(m, end, "backward");
  r.setStart(a.node, a.offset);
  try { r.setEnd(b.node, b.offset); } catch { r.collapse(true); }
  if (r.collapsed && start !== end) {
    // Start landed after end (empty segments in between): fall back to the end point.
    r.setStart(b.node, b.offset);
  }
  return r;
}

/** String offset for a DOM point inside the model's root (or null if outside). */
export function offsetOf(m: TextModel, node: Node, offset: number): number | null {
  if (node !== m.root && !m.root.contains(node)) return null;
  if (node.nodeType === Node.TEXT_NODE) {
    for (const s of m.segs) if (s.kind === "text" && s.node === node) return s.start + Math.min(offset, s.end - s.start);
  }
  // Element point, or a text node that is not part of the text (placeholder, formatting):
  // count everything that lies before the point.
  const probe = document.createRange();
  try { probe.setStart(node, offset); } catch { return null; }
  probe.collapse(true);
  let off = 0;
  for (const s of m.segs) {
    const before = s.kind === "text" ? probe.comparePoint(s.node, s.node.data.length) <= 0 : probe.comparePoint(s.at.node, s.at.offset) <= 0;
    if (!before) break;
    off = s.end;
  }
  return off;
}

/** True when [start,end) overlaps a non-editable (contenteditable=false) island. */
export function touchesAtomic(m: TextModel, start: number, end: number): boolean {
  for (const s of m.segs) if (s.kind === "text" && s.atomic && s.start < end && start < s.end) return true;
  return false;
}

/** Client rects for [start,end), one or more per line, built per text node so element boxes never leak in. */
export function rectsFor(m: TextModel, start: number, end: number): DOMRect[] {
  const out: DOMRect[] = [];
  if (end <= start) return out;
  const r = document.createRange();
  for (const s of m.segs) {
    if (s.kind !== "text" || s.end <= start || s.start >= end) continue;
    const a = Math.max(start, s.start) - s.start;
    const b = Math.min(end, s.end) - s.start;
    r.setStart(s.node, a);
    r.setEnd(s.node, b);
    for (const rect of Array.from(r.getClientRects())) {
      if (rect.width > 0.5 && rect.height > 0) out.push(rect);
    }
  }
  return mergeLineRects(out);
}

/** Merge adjacent rects on the same line (spans split words into several text nodes). */
export function mergeLineRects(rects: DOMRect[]): DOMRect[] {
  const out: DOMRect[] = [];
  for (const r of rects) {
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.bottom - r.bottom) < 2 && r.left - prev.right < 2 && r.left >= prev.left - 1) {
      out[out.length - 1] = new DOMRect(prev.left, Math.min(prev.top, r.top), Math.max(prev.right, r.right) - prev.left, Math.max(prev.bottom, r.bottom) - Math.min(prev.top, r.top));
    } else out.push(r);
  }
  return out;
}

const STYLED = "a, b, strong, i, em, u, s, del, sub, sup, code, mark, li, blockquote, h1, h2, h3, h4, h5, h6, td, th";

/** Offsets in [start, end) where one element's text gives way to another's, or null when nothing there is formatted. */
export function styleCuts(m: TextModel, start: number, end: number): number[] | null {
  const cuts: number[] = [];
  let formatted = false;
  let prev: Seg | null = null;
  for (const seg of m.segs) {
    if (seg.end <= start || seg.start >= end) continue;
    if (seg.kind === "text") {
      const styled = seg.node.parentElement?.closest(STYLED);
      if (styled && m.root !== styled && m.root.contains(styled)) formatted = true;
      if (prev?.kind === "text" && prev.node.parentElement !== seg.node.parentElement) { formatted = true; cuts.push(seg.start); }
      else if (prev?.kind === "break") cuts.push(seg.start);
    } else cuts.push(seg.start);
    prev = seg;
  }
  return formatted ? cuts : null;
}
