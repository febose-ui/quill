// Pure geometry for the floating UI. Everything is in viewport coordinates
// (the elements are position: fixed inside Quill's shadow root).

export type Box = { left: number; top: number; right: number; bottom: number };
export type Size = { width: number; height: number };
export type Viewport = { width: number; height: number };

export const MARGIN = 8;
/** A selection this close to its field's edge counts as being on the edge line. */
export const FIELD_EDGE = 24;

export function toBox(r: { left: number; top: number; right: number; bottom: number }): Box {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/** Bounding box of several rects (null for none). */
export function unionBox(rects: ArrayLike<{ left: number; top: number; right: number; bottom: number }>): Box | null {
  if (!rects.length) return null;
  const b = toBox(rects[0]);
  for (let i = 1; i < rects.length; i++) {
    const r = rects[i];
    b.left = Math.min(b.left, r.left); b.top = Math.min(b.top, r.top);
    b.right = Math.max(b.right, r.right); b.bottom = Math.max(b.bottom, r.bottom);
  }
  return b;
}

export function intersects(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export function intersect(a: Box, b: Box): Box | null {
  const r = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  return r.right > r.left && r.bottom > r.top ? r : null;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Panel placement: below the anchor, flipped above when it would run off the
 * bottom of the viewport (and fits above), otherwise on the roomier side;
 * always clamped inside the viewport.
 */
export function placePanel(anchor: Box, size: Size, vp: Viewport, gap = 8, field?: Box | null): { left: number; top: number; placement: "below" | "above" } {
  // A selection on the field's first/last line: open outside the field rather
  // than a few pixels over its padding and border.
  const top0 = field && anchor.top - field.top >= 0 && anchor.top - field.top < FIELD_EDGE ? field.top : anchor.top;
  const bottom0 = field && field.bottom - anchor.bottom >= 0 && field.bottom - anchor.bottom < FIELD_EDGE ? field.bottom : anchor.bottom;
  const below = bottom0 + gap;
  const above = top0 - gap - size.height;
  const fitsBelow = below + size.height <= vp.height - MARGIN;
  const fitsAbove = above >= MARGIN;
  let placement: "below" | "above" = "below";
  if (!fitsBelow && (fitsAbove || anchor.top > vp.height - anchor.bottom)) placement = "above";
  const rawTop = placement === "below" ? below : above;
  const top = clamp(rawTop, MARGIN, Math.max(MARGIN, vp.height - size.height - MARGIN));
  const left = clamp(anchor.left, MARGIN, Math.max(MARGIN, vp.width - size.width - MARGIN));
  return { left, top, placement };
}

/**
 * The round selection button: centred under the end of the selection's last
 * line, or above the first line when there is no room below.
 */
export function placeSelectionButton(first: Box, last: Box, size: number, vp: Viewport): { left: number; top: number } {
  let top = last.bottom + 4;
  if (top + size > vp.height - MARGIN) top = first.top - 4 - size;
  const left = clamp(last.right - size / 2, MARGIN, vp.width - size - MARGIN);
  return { left, top: clamp(top, MARGIN, vp.height - size - MARGIN) };
}

/** Gap kept between the pill's right edge and the field's right edge (the issue badge lives in 8..34 px). */
export const PILL_RIGHT_GAP = 44;

/**
 * The reply pill: bottom-right of the visible part of the field, `PILL_RIGHT_GAP`
 * from its right edge. Returns the pill's right edge and top (callers anchor the
 * pill by its right edge so its width does not need measuring), or null when
 * the field is not on screen.
 */
export function placePill(field: Box, height: number, vp: Viewport): { right: number; top: number } | null {
  const visible = intersect(field, { left: 0, top: 0, right: vp.width, bottom: vp.height });
  if (!visible) return null;
  const right = field.right - PILL_RIGHT_GAP;
  const fieldH = field.bottom - field.top;
  let top: number;
  if (fieldH < height + 12) top = field.top + (fieldH - height) / 2;
  else top = visible.bottom - 6 - height;
  if (top + height > vp.height || top < 0) return null;
  return { right, top };
}
