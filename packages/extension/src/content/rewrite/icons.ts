// Icons as data, built with DOM APIs (no innerHTML: pages like Gmail enforce
// Trusted Types, and the panel renders them through Preact).

export type IconNode = [tag: string, attrs: Record<string, string>];
export type IconDef = { viewBox: string; nodes: IconNode[]; stroke?: boolean };

const STROKE = { fill: "none", stroke: "currentColor", "stroke-width": "1.9", "stroke-linecap": "round", "stroke-linejoin": "round" };

/** Quill's pen-with-sparkle mark used for every AI entry point. */
export const SPARKLE_PEN: IconDef = {
  viewBox: "0 0 24 24",
  stroke: true,
  nodes: [
    ["path", { d: "M4.5 19.5l1.1-4.1L15.2 5.8a2.05 2.05 0 0 1 2.9 2.9l-9.6 9.6z" }],
    ["path", { d: "M13.6 7.4l2.9 2.9" }],
    ["path", { d: "M19 13.6l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z", fill: "currentColor", stroke: "none" }],
    ["path", { d: "M8 3.6l.45 1 1 .45-1 .45L8 6.5l-.45-1-1-.45 1-.45z", fill: "currentColor", stroke: "none" }],
  ],
};

export const CLOSE: IconDef = { viewBox: "0 0 24 24", stroke: true, nodes: [["path", { d: "M6 6l12 12M18 6L6 18" }]] };
export const ARROW_RIGHT: IconDef = { viewBox: "0 0 24 24", stroke: true, nodes: [["path", { d: "M5 12h13M13 6l6 6-6 6" }]] };
export const BACK: IconDef = { viewBox: "0 0 24 24", stroke: true, nodes: [["path", { d: "M19 12H6M11 6l-6 6 6 6" }]] };
export const STOP: IconDef = { viewBox: "0 0 24 24", nodes: [["rect", { x: "6.5", y: "6.5", width: "11", height: "11", rx: "2.5", fill: "currentColor" }]] };
export const CHEVRON: IconDef = { viewBox: "0 0 24 24", stroke: true, nodes: [["path", { d: "M9 6l6 6-6 6" }]] };

const SVG_NS = "http://www.w3.org/2000/svg";

export function iconAttrs(def: IconDef): Record<string, string> {
  return { viewBox: def.viewBox, "aria-hidden": "true", focusable: "false", ...(def.stroke ? STROKE : { fill: "currentColor" }) };
}

export function iconElement(def: IconDef, size = 16): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries(iconAttrs(def))) svg.setAttribute(k, v);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  for (const [tag, attrs] of def.nodes) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    svg.appendChild(n);
  }
  return svg;
}
