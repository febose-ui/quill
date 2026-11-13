// Flattens a contenteditable subtree into a plain string plus a map from string
// offsets back to DOM positions. Block boundaries and <br> become "\n" so the
// engine sees sentences and paragraphs the way the user sees them.

export type TextSeg = { kind: "text"; node: Text; start: number; end: number; atomic: boolean };
export type BreakSeg = { kind: "break"; start: number; end: number; /** node just before the break, if any */ after: Node | null };
export type Seg = TextSeg | BreakSeg;

export type TextModel = { text: string; segs: Seg[]; root: HTMLElement };

const BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DD", "DETAILS", "DIALOG", "DIV", "DL", "DT", "FIELDSET",
  "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HGROUP", "HR",
  "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE", "TBODY", "THEAD", "TFOOT", "TR",
  "TD", "TH", "UL", "CAPTION",
]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "BUTTON", "IFRAME", "OBJECT", "VIDEO", "AUDIO", "CANVAS", "SVG", "MATH", "IMG"]);

export function isBlock(el: Element): boolean {
  return BLOCK_TAGS.has(el.tagName);
}

function isSkipped(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName.toUpperCase())) return true;
  if ((el as HTMLElement).hidden) return true;
  if (el.getAttribute("aria-hidden") === "true" && el.getAttribute("contenteditable") === "false") return true;
  // Our own UI, should it ever be inserted into a page subtree.
  if (el.tagName === "QUILL-ROOT" || el.hasAttribute("data-quill-ui")) return true;
  return false;
}

/** True for a <br> that only keeps an otherwise-empty or text-final block open. */
function isTrailingBr(br: Element): boolean {
  let n: Node | null = br.nextSibling;
  while (n) {
    if (n.nodeType === Node.TEXT_NODE) { if ((n as Text).data.length) return false; }
    else if (n.nodeType === Node.ELEMENT_NODE) {
      const e = n as Element;
      if (isBlock(e)) return true;
      if (e.tagName === "BR" || (e.textContent ?? "").length) return false;
    }
    n = n.nextSibling;
  }
  // Last thing in its parent: trailing only if the parent is a block (or the root).
  const p = br.parentElement;
  return !p || isBlock(p) || p.isContentEditable === false || p.getAttribute("contenteditable") !== null;
}

export function buildTextModel(root: HTMLElement): TextModel {
  const segs: Seg[] = [];
  const parts: string[] = [];
  let len = 0;
  let lastChar = "";
  let pendingBreak = false;
  let lastNode: Node | null = null;

  const pushBreak = () => {
    segs.push({ kind: "break", start: len, end: len + 1, after: lastNode });
    parts.push("\n");
    len += 1;
    lastChar = "\n";
  };
  const flushPending = () => {
    if (pendingBreak && len > 0 && lastChar !== "\n") pushBreak();
    pendingBreak = false;
  };

  const walk = (node: Node, atomic: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node as Text;
      const data = t.data;
      if (!data.length) return;
      flushPending();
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
      if (!isTrailingBr(el)) { flushPending(); pushBreak(); }
      else if (len > 0) pendingBreak = true;
      lastNode = el;
      return;
    }
    const block = el !== root && isBlock(el);
    const childAtomic = atomic || (el !== root && el.getAttribute("contenteditable") === "false");
    if (block) pendingBreak = true;
    for (let c = el.firstChild; c; c = c.nextSibling) walk(c, childAtomic);
    if (block) pendingBreak = true;
  };
  walk(root, false);
  return { text: parts.join(""), segs, root };
}

export type DomPoint = { node: Node; offset: number };

function textSegs(m: TextModel): TextSeg[] {
  return m.segs.filter((s): s is TextSeg => s.kind === "text");
}

/**
 * DOM point for a string offset. `bias` picks the side at boundaries:
 * "forward" prefers the start of the following text node (use for range starts),
 * "backward" the end of the preceding one (use for range ends).
 */
export function pointAt(m: TextModel, offset: number, bias: "forward" | "backward"): DomPoint {
  const ts = textSegs(m);
  if (!ts.length) return { node: m.root, offset: 0 };
  if (bias === "forward") {
    for (const s of ts) {
      if (offset < s.end) return { node: s.node, offset: Math.max(0, offset - s.start) };
    }
    const last = ts[ts.length - 1];
    return { node: last.node, offset: last.node.data.length };
  }
  for (let i = ts.length - 1; i >= 0; i--) {
    const s = ts[i];
    if (offset > s.start) return { node: s.node, offset: Math.min(s.end, offset) - s.start };
  }
  return { node: ts[0].node, offset: 0 };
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
  if (!m.root.contains(node)) return null;
  if (node.nodeType === Node.TEXT_NODE) {
    for (const s of m.segs) if (s.kind === "text" && s.node === node) return s.start + Math.min(offset, s.end - s.start);
  }
  // Element (or untracked text node): first text segment at/after the point.
  const probe = document.createRange();
  try { probe.setStart(node, offset); } catch { return null; }
  probe.collapse(true);
  for (const s of m.segs) {
    if (s.kind !== "text") continue;
    // comparePoint >= 0: the segment starts at or after the probe point.
    if (probe.comparePoint(s.node, 0) >= 0) return s.start;
  }
  return m.text.length;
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
