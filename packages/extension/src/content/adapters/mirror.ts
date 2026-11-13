// Measures where characters of a <textarea>/<input> are drawn, without touching
// the field: an invisible div with the same box and typography is laid out with
// the same text, and Range rects are read from it.

const COPIED = [
  "boxSizing", "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariant", "fontStretch",
  "fontFeatureSettings", "fontKerning", "fontVariantLigatures", "fontVariationSettings",
  "letterSpacing", "wordSpacing", "lineHeight", "textTransform", "textIndent", "textAlign",
  "tabSize", "direction", "writingMode", "textRendering", "hyphens",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
] as const;

export class TextMirror {
  private div: HTMLDivElement;
  private textNode: Text;
  private lastText = "";
  private styleKey = "";

  constructor(private field: HTMLTextAreaElement | HTMLInputElement, host: HTMLElement) {
    this.div = document.createElement("div");
    this.div.setAttribute("aria-hidden", "true");
    this.div.setAttribute("data-quill-ui", "mirror");
    const st = this.div.style;
    st.position = "fixed";
    st.left = "-100000px";
    st.top = "0";
    st.visibility = "hidden";
    st.pointerEvents = "none";
    st.overflow = "hidden";
    st.borderStyle = "solid";
    st.borderColor = "transparent";
    st.margin = "0";
    st.contain = "layout style";
    this.textNode = document.createTextNode("");
    this.div.appendChild(this.textNode);
    host.appendChild(this.div);
  }

  private sync(text: string) {
    const cs = getComputedStyle(this.field);
    const isInput = this.field instanceof HTMLInputElement;
    // clientWidth excludes the scrollbar, so the mirror wraps exactly like the field.
    const w = this.field.clientWidth;
    const h = this.field.clientHeight;
    const key = [w, h, ...COPIED.map((k) => cs[k])].join("|");
    if (key !== this.styleKey) {
      this.styleKey = key;
      const st = this.div.style;
      for (const k of COPIED) (st as unknown as Record<string, string>)[k] = cs[k];
      st.boxSizing = "border-box";
      st.borderWidth = "0";
      st.width = `${w}px`;
      st.height = isInput ? `${h}px` : "auto";
      st.whiteSpace = isInput ? "pre" : "pre-wrap";
      st.overflowWrap = isInput ? "normal" : "break-word";
      st.wordBreak = cs.wordBreak;
      if (isInput) {
        // Inputs centre their single line vertically.
        st.display = "flex";
        st.alignItems = "center";
      } else st.display = "block";
    }
    // A trailing newline needs a character after it to produce a line box.
    const shown = (isInput ? text : text.endsWith("\n") ? text + "​" : text) || "​";
    if (shown !== this.lastText) {
      this.lastText = shown;
      this.textNode.data = shown;
    }
  }

  /** Viewport rects for [start,end) of `text` as drawn inside the field. */
  rects(text: string, start: number, end: number): DOMRect[] {
    if (end <= start || !this.field.isConnected) return [];
    this.sync(text);
    const len = this.textNode.data.length;
    const r = document.createRange();
    r.setStart(this.textNode, Math.min(start, len));
    r.setEnd(this.textNode, Math.min(end, len));
    const base = this.div.getBoundingClientRect();
    const fr = this.field.getBoundingClientRect();
    // getBoundingClientRect is in CSS px after transforms; scale handles CSS zoom/transforms on the field.
    const sx = this.field.offsetWidth ? fr.width / this.field.offsetWidth : 1;
    const sy = this.field.offsetHeight ? fr.height / this.field.offsetHeight : 1;
    const ox = fr.left + this.field.clientLeft * sx - this.field.scrollLeft * sx;
    const oy = fr.top + this.field.clientTop * sy - this.field.scrollTop * sy;
    const out: DOMRect[] = [];
    for (const rc of Array.from(r.getClientRects())) {
      if (rc.width < 0.5) continue;
      out.push(new DOMRect(ox + (rc.left - base.left) * sx, oy + (rc.top - base.top) * sy, rc.width * sx, rc.height * sy));
    }
    return out;
  }

  destroy() {
    this.div.remove();
  }
}
