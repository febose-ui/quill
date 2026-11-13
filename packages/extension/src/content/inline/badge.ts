// The round floating badge in the focused field's bottom-right corner.
import type { BadgeView } from "./logic";
import { h, icon, ICONS, px, setStyle } from "./dom";

export const BADGE_SIZE = 26;
export const BADGE_INSET = 8;
/** Fields smaller than this get no badge. */
export const BADGE_MIN_W = 60;
export const BADGE_MIN_H = 24;

export class Badge {
  readonly wrap: HTMLDivElement;
  readonly btn: HTMLButtonElement;
  private face: HTMLSpanElement;
  private tip: HTMLDivElement;
  private style: Record<string, string> = {};
  private faceKey = "";
  private shown = false;
  private forcedTip: string | null = null;
  private tipTimer: ReturnType<typeof setTimeout> | null = null;
  hovered = false;
  view: BadgeView | null = null;

  constructor(layer: HTMLElement, onClick: () => void, onHover: (over: boolean) => void) {
    this.face = h("span", { class: "q-badge-face" });
    this.btn = h("button", { class: "q-badge", type: "button", "aria-label": "Quill" },
      h("span", { class: "q-badge-ring", "aria-hidden": "true" }), this.face);
    this.tip = h("div", { class: "q-tip", role: "tooltip" });
    this.wrap = h("div", { class: "q-badge-wrap", "data-quill-ui": "badge" }, this.btn, this.tip);
    this.wrap.style.display = "none";
    this.wrap.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the field
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) this.wrap.addEventListener(t, (e) => e.stopPropagation());
    this.btn.addEventListener("click", onClick);
    this.wrap.addEventListener("mouseenter", () => { this.hovered = true; onHover(true); });
    this.wrap.addEventListener("mouseleave", () => { this.hovered = false; onHover(false); });
    layer.appendChild(this.wrap);
  }

  /** Show a message under the badge for a few seconds (e.g. side panel couldn't open). */
  flashTip(text: string, ms = 3500) {
    this.forcedTip = text;
    this.tip.textContent = text;
    this.wrap.classList.add("q-tip-on");
    if (this.tipTimer) clearTimeout(this.tipTimer);
    this.tipTimer = setTimeout(() => {
      this.forcedTip = null;
      this.wrap.classList.remove("q-tip-on");
      if (this.view) this.tip.textContent = this.view.tip;
    }, ms);
  }

  /**
   * Position (viewport coords of the field's border box) and state. `pos` null hides.
   */
  render(pos: { x: number; y: number; fixed: boolean } | null, view: BadgeView | null) {
    const st = this.style;
    if (!pos || !view) {
      if (this.shown) {
        this.shown = false;
        this.wrap.classList.remove("q-show");
        setStyle(this.wrap, st, "display", "none");
      }
      return;
    }
    setStyle(this.wrap, st, "display", "block");
    setStyle(this.wrap, st, "position", pos.fixed ? "fixed" : "absolute");
    setStyle(this.wrap, st, "left", px(pos.x));
    setStyle(this.wrap, st, "top", px(pos.y));
    if (!this.shown) {
      this.shown = true;
      requestAnimationFrame(() => { if (this.shown) this.wrap.classList.add("q-show"); });
    }
    this.setView(view);
  }

  private setView(v: BadgeView) {
    const prev = this.view;
    this.view = v;
    const b = this.btn;
    b.dataset.state = v.kind;
    b.toggleAttribute("data-busy", v.busy);
    b.style.setProperty("--q-badge-bg", v.color);
    if (v.category) b.dataset.cat = v.category; else delete b.dataset.cat;
    b.setAttribute("aria-label", v.tip);
    if (!this.forcedTip) this.tip.textContent = v.tip;
    const key = v.kind === "count" ? `n${v.count}` : v.kind;
    if (key === this.faceKey) return;
    this.faceKey = key;
    const face = this.face;
    face.replaceChildren();
    if (v.kind === "count") face.append(h("span", { class: "q-badge-count" }, v.count > 99 ? "99+" : String(v.count)));
    else if (v.kind === "clean") face.append(icon(ICONS.check, { size: 14, stroke: 3 }));
    else if (v.kind === "offline") face.append(icon(ICONS.offline, { size: 14, stroke: 2.4 }));
    else if (v.kind === "error") face.append(icon(ICONS.alert, { size: 14, stroke: 3 }));
    else face.append(icon(ICONS.nib, { size: 14, stroke: 2 }));
    // Smooth transition between faces (count changes slide in).
    if (prev && typeof face.animate === "function") {
      const up = prev.kind === "count" && v.kind === "count" && v.count < prev.count;
      face.animate(
        [{ transform: `translateY(${up ? -5 : 5}px) scale(.85)`, opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 200, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
    }
  }

  destroy() {
    if (this.tipTimer) clearTimeout(this.tipTimer);
    this.wrap.remove();
  }
}
