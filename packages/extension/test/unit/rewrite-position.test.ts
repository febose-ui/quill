import { describe, expect, it } from "vitest";
import { PILL_RIGHT_GAP, placePanel, placePill, placeSelectionButton, unionBox } from "../../src/content/rewrite/position";

const vp = { width: 1000, height: 800 };
const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe("placePanel", () => {
  it("goes below the anchor when it fits", () => {
    expect(placePanel(box(100, 100, 300, 120), { width: 380, height: 200 }, vp)).toEqual({ left: 100, top: 128, placement: "below" });
  });
  it("flips above near the viewport bottom", () => {
    const p = placePanel(box(100, 700, 300, 720), { width: 380, height: 200 }, vp);
    expect(p.placement).toBe("above");
    expect(p.top).toBe(700 - 8 - 200);
  });
  it("opens outside the field when the selection is on its first or last line", () => {
    const field = box(80, 690, 600, 760);
    // Selection on the first line, flipped above: clears the field's top edge.
    const p = placePanel(box(100, 700, 300, 720), { width: 380, height: 200 }, vp, 8, field);
    expect(p).toMatchObject({ placement: "above", top: 690 - 8 - 200 });
    // Selection on the last line of a field higher up: opens below the field.
    const q = placePanel(box(100, 140, 300, 160), { width: 380, height: 200 }, vp, 8, box(80, 40, 600, 170));
    expect(q).toMatchObject({ placement: "below", top: 170 + 8 });
    // Selection in the middle of a tall field: stays anchored to the selection.
    const r = placePanel(box(100, 300, 300, 320), { width: 380, height: 200 }, vp, 8, box(80, 40, 600, 700));
    expect(r).toMatchObject({ placement: "below", top: 328 });
  });
  it("clamps into the viewport horizontally and vertically", () => {
    const p = placePanel(box(900, 300, 990, 320), { width: 380, height: 900 }, vp);
    expect(p.left).toBe(1000 - 380 - 8);
    expect(p.top).toBe(8);
    const q = placePanel(box(-50, -100, 10, -80), { width: 380, height: 200 }, vp);
    expect(q.left).toBe(8);
    expect(q.top).toBeGreaterThanOrEqual(8);
  });
});

describe("placeSelectionButton", () => {
  it("sits under the end of the last line", () => {
    expect(placeSelectionButton(box(10, 50, 200, 70), box(10, 70, 120, 90), 30, vp)).toEqual({ left: 105, top: 94 });
  });
  it("moves above the first line at the bottom of the viewport", () => {
    expect(placeSelectionButton(box(10, 760, 200, 780), box(10, 780, 120, 798), 30, vp).top).toBe(760 - 4 - 30);
  });
});

describe("placePill", () => {
  it("anchors its right edge 44px from the field's right edge, at the bottom", () => {
    expect(placePill(box(100, 100, 700, 400), 28, vp)).toEqual({ right: 700 - PILL_RIGHT_GAP, top: 400 - 6 - 28 });
  });
  it("uses the visible bottom of a field taller than the viewport", () => {
    expect(placePill(box(100, 100, 700, 2000), 28, vp)!.top).toBe(800 - 6 - 28);
  });
  it("centres vertically in a short field", () => {
    expect(placePill(box(100, 100, 700, 130), 28, vp)!.top).toBe(101);
  });
  it("is null for off-screen fields", () => {
    expect(placePill(box(100, 900, 700, 1000), 28, vp)).toBeNull();
  });
});

describe("unionBox", () => {
  it("bounds several rects", () => {
    expect(unionBox([box(10, 10, 50, 30), box(5, 30, 40, 50)])).toEqual(box(5, 10, 50, 50));
    expect(unionBox([])).toBeNull();
  });
});
