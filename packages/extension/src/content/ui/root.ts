// One shadow-DOM host per frame for all of Quill's in-page UI, so site CSS can't
// leak in and ours can't leak out. The host sits at document (0,0) with zero
// size; children position themselves absolutely in document coordinates (or
// fixed, for fields inside fixed containers).
//
// Modal dialogs, popovers and full-screen elements are drawn in the browser's
// top layer, above any z-index, and clicks outside them are blocked or close them. While focus is in one, the host moves into it and is shown as a
// popover, which puts it on top without being clipped by the dialog.
import themeCss from "../../shared/theme.css?inline";
import { applyTheme } from "../../shared/theme";
import type { Theme } from "../../shared/settings";

export type UiRoot = {
  host: HTMLElement;
  shadow: ShadowRoot;
  /** Underlines and other non-interactive decorations (pointer-events: none). */
  decorations: HTMLElement;
  /** Badges, cards, toolbars (interactive). */
  floating: HTMLElement;
  /** Hidden measurement area (text mirrors). */
  measure: HTMLElement;
  /** Add a stylesheet (CSS text) to the shadow root once per key. */
  addStyle(key: string, css: string): void;
  setTheme(t: Theme): void;
  /** Re-check that the UI sits above whatever holds the focus. */
  place(): void;
  /** Called after the host moved: everything measured before is stale. */
  onMoved(fn: () => void): void;
  destroy(): void;
};

const BASE_CSS = `
:host { all: initial; position: absolute !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important;
  z-index: 2147483646 !important; display: block !important; overflow: visible !important; contain: none !important; pointer-events: none !important; }
.q-layer { position: absolute; top: 0; left: 0; width: 0; height: 0; overflow: visible; }
.q-decorations { pointer-events: none; }
.q-floating { pointer-events: none; font-family: var(--q-font); color: var(--q-text); font-size: 14px; line-height: 1.4; }
.q-floating > * { pointer-events: auto; }
.q-measure { position: fixed; left: -100000px; top: 0; visibility: hidden; pointer-events: none; }
*, *::before, *::after { box-sizing: border-box; }
`;

const matches = (el: Element, selector: string) => {
  try { return el.matches(selector); } catch { return false; }
};

/**
 * The innermost dialog, popover or full-screen element around `el`. An overlay
 * has to live inside it: clicks outside are blocked, or close the popover.
 */
function topLayerAround(el: Element | null): Element | null {
  for (let n: Element | null = el; n && n !== document.documentElement; n = n.assignedSlot ?? n.parentElement ?? (n.getRootNode() as ShadowRoot).host ?? null) {
    if ((matches(n, ":modal") || matches(n, ":popover-open")) && !matches(n, "textarea, input, [contenteditable]")) return n;
  }
  return null;
}

function deepActive(): Element | null {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

export function createUiRoot(): UiRoot {
  const host = document.createElement("quill-root");
  host.setAttribute("data-quill-ui", "root");
  const shadow = host.attachShadow({ mode: "open" });
  const styles = new Map<string, HTMLStyleElement>();
  const addStyle = (key: string, css: string) => {
    if (styles.has(key)) return;
    const st = document.createElement("style");
    st.textContent = css;
    shadow.appendChild(st);
    styles.set(key, st);
  };
  addStyle("theme", themeCss);
  addStyle("base", BASE_CSS);
  const layer = (cls: string) => {
    const d = document.createElement("div");
    d.className = `q-layer ${cls}`;
    shadow.appendChild(d);
    return d;
  };
  const decorations = layer("q-decorations");
  const floating = layer("q-floating");
  const measure = layer("q-measure");

  const moved: (() => void)[] = [];
  const place = () => {
    const active = deepActive();
    // Focus in Quill's own panel, or nowhere: stay, as long as that place still exists.
    const stay = !active || active === document.body || active === host || active.getRootNode() === shadow;
    const top = topLayerAround(stay ? host.parentElement : active);
    const home = top ?? document.documentElement;
    if (host.parentNode === home) return;
    host.removeAttribute("popover");
    home.appendChild(host);
    if (top && typeof host.showPopover === "function") {
      host.setAttribute("popover", "manual");
      host.showPopover();
    }
    for (const fn of moved) fn();
  };
  place();
  const events = ["focusin", "fullscreenchange", "toggle", "close"];
  for (const e of events) document.addEventListener(e, place, true);

  // Some SPAs wipe <html> children or re-render body; keep the host attached.
  const keepAlive = new MutationObserver(() => {
    if (!host.isConnected) place();
  });
  keepAlive.observe(document.documentElement, { childList: true });

  return {
    host, shadow, decorations, floating, measure, addStyle,
    setTheme: (t) => applyTheme(host, t),
    place,
    onMoved: (fn) => { moved.push(fn); },
    destroy() {
      keepAlive.disconnect();
      for (const e of events) document.removeEventListener(e, place, true);
      host.remove();
    },
  };
}
