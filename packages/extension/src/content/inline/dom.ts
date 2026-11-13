// Tiny DOM helpers for the in-page UI. Everything is built with createElement /
// createElementNS (never innerHTML) so pages with Trusted Types still work.

type Child = Node | string | null | undefined | false;
type Props = Record<string, string | number | boolean | null | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === false || v === null || v === undefined) continue;
      if (k === "class") el.className = String(v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
  return el;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** An inline SVG icon from path data (24x24 viewBox, stroked). */
export function icon(paths: string[], opts: { size?: number; fill?: boolean; stroke?: number } = {}): SVGSVGElement {
  const s = document.createElementNS(SVG_NS, "svg");
  const size = String(opts.size ?? 14);
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("width", size);
  s.setAttribute("height", size);
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("fill", opts.fill ? "currentColor" : "none");
  s.setAttribute("stroke", opts.fill ? "none" : "currentColor");
  s.setAttribute("stroke-width", String(opts.stroke ?? 2.4));
  s.setAttribute("stroke-linecap", "round");
  s.setAttribute("stroke-linejoin", "round");
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    s.appendChild(p);
  }
  return s;
}

export const ICONS = {
  check: ["M5 12.5l4.2 4.2L19 7"],
  // A nib: Quill's own mark.
  nib: ["M12 3l5.5 9.5L12 21l-5.5-8.5z", "M12 12.2v8.6", "M12 12.2a1.4 1.4 0 1 0 0-.01"],
  offline: ["M4 4l16 16", "M8.5 8.6A5 5 0 0 0 7 18h9", "M19.4 15.6A3.5 3.5 0 0 0 16.5 11 5 5 0 0 0 11 7.1"],
  alert: ["M12 7.5v6", "M12 17h.01"],
  arrow: ["M5 12h13", "M13 7l5 5-5 5"],
  external: ["M14 4h6v6", "M20 4l-9 9", "M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"],
};

/** Set a style property only when it differs from what we last wrote (avoids style invalidation). */
export function setStyle(el: HTMLElement, cache: Record<string, string>, prop: string, value: string): void {
  if (cache[prop] === value) return;
  cache[prop] = value;
  el.style.setProperty(prop, value);
}

/** Next composed-tree ancestor (crosses open shadow roots and slots). */
export function composedParent(n: Element): Element | null {
  if (n.assignedSlot) return n.assignedSlot;
  if (n.parentElement) return n.parentElement;
  const root = n.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** Focused element, looking through open shadow roots. */
export function deepActiveElement(doc: Document = document): Element | null {
  let a: Element | null = doc.activeElement;
  while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

export function px(n: number): string {
  return `${Math.round(n * 100) / 100}px`;
}
