// One shadow-DOM host per frame for all of Quill's in-page UI, so site CSS can't
// leak in and ours can't leak out. The host sits at document (0,0) with zero
// size; children position themselves absolutely in document coordinates (or
// fixed, for fields inside fixed containers).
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
  (document.documentElement ?? document.body).appendChild(host);

  // Some SPAs wipe <html> children or re-render body; keep the host attached.
  const keepAlive = new MutationObserver(() => {
    if (!host.isConnected) (document.documentElement ?? document.body).appendChild(host);
  });
  keepAlive.observe(document.documentElement, { childList: true });

  return {
    host, shadow, decorations, floating, measure, addStyle,
    setTheme: (t) => applyTheme(host, t),
    destroy() { keepAlive.disconnect(); host.remove(); },
  };
}
