// Content-script entry (one per frame). Wires settings, the shadow-DOM UI root
// and the feature modules together, and routes side-panel commands.
import type { BackgroundToContent, DocState } from "../shared/messages";
import { getSettings, hostOf, isSiteEnabled, onSettingsChanged, type Settings } from "../shared/settings";
import { createUiRoot, type UiRoot } from "./ui/root";
import { isGoogleDocs, isGoogleDocsChildFrame, type ContentContext, type ContentController } from "./context";
import { startInline, type InlineController } from "./inline/index";
import { startRewrite } from "./rewrite/index";
import { startSynonyms } from "./synonyms/index";
import { startSnippets } from "./snippets/index";
import { startAutoCorrect } from "./autocorrect/index";
import { startGoogleDocs } from "./gdocs/index";

declare global {
  interface Window { __quillContentLoaded?: boolean }
}

function throttlePublish() {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: { state: DocState | null } | null = null;
  const send = () => {
    timer = null;
    if (!pending) return;
    const { state } = pending;
    pending = null;
    last = Date.now();
    try {
      void chrome.runtime.sendMessage({ type: "docState", state }).catch(() => {});
    } catch { /* extension reloaded: context invalidated */ }
  };
  return (state: DocState | null) => {
    pending = { state };
    const wait = 120 - (Date.now() - last);
    if (wait <= 0 && !timer) send();
    else if (!timer) timer = setTimeout(send, Math.max(0, wait));
  };
}

async function main() {
  if (window.__quillContentLoaded) return;
  window.__quillContentLoaded = true;
  if (location.protocol === "chrome-extension:" || location.protocol === "chrome:") return;

  let settings: Settings = await getSettings();
  const host = hostOf(location.href) || (window !== window.top ? hostOf(document.referrer) : "");
  const listeners = new Set<(s: Settings) => void>();
  let ui: UiRoot | null = null;
  let inline: InlineController | null = null;
  let modules: ContentController[] = [];
  const publish = throttlePublish();

  const ctx: ContentContext = {
    get ui() {
      if (!ui) { ui = createUiRoot(); ui.setTheme(settings.theme); }
      return ui;
    },
    get settings() { return settings; },
    get active() { return isSiteEnabled(settings, host); },
    onSettings(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    sessionFor: (el) => inline?.sessionFor(el) ?? null,
    activeSession: () => inline?.activeSession() ?? null,
    publishState: publish,
    async openSidePanel() {
      try {
        const r = (await chrome.runtime.sendMessage({ type: "openSidePanel" })) as { ok?: boolean } | undefined;
        return !!r?.ok;
      } catch { return false; }
    },
  };

  const start = () => {
    if (modules.length) return;
    if (isGoogleDocs()) {
      if (window === window.top) modules = [startGoogleDocs(ctx)];
      return;
    }
    // Docs' hidden text-event iframe (about:blank) holds a hidden contenteditable that receives the keystrokes.
    // Checking it would send every keystroke to the engine for nothing; the top frame reads the document instead.
    if (isGoogleDocsChildFrame()) return;
    inline = startInline(ctx);
    modules = [inline, startRewrite(ctx), startSynonyms(ctx), startSnippets(ctx), startAutoCorrect(ctx)];
  };
  const stop = () => {
    for (const m of modules) { try { m.destroy(); } catch { /* ignore */ } }
    modules = [];
    inline = null;
    ui?.destroy();
    ui = null;
    publish(null);
  };

  if (ctx.active) start();

  // The panel must not keep showing the text of a page or frame that is gone.
  window.addEventListener("pagehide", () => {
    try {
      void chrome.runtime.sendMessage({ type: "docState", state: null }).catch(() => {});
    } catch { /* extension reloaded: context invalidated */ }
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) for (const m of modules) m.republish?.();
  });

  onSettingsChanged((s) => {
    const wasActive = isSiteEnabled(settings, host);
    settings = s;
    ui?.setTheme(s.theme);
    const nowActive = isSiteEnabled(s, host);
    if (wasActive && !nowActive) stop();
    else if (!wasActive && nowActive) start();
    for (const m of modules) m.onSettings?.(s);
    for (const cb of listeners) cb(s);
  });

  chrome.runtime.onMessage.addListener((msg: BackgroundToContent, _sender, sendResponse) => {
    if (msg.type === "ping") { sendResponse({ ok: true, active: ctx.active }); return false; }
    if (msg.type === "requestState") { for (const m of modules) m.republish?.(); sendResponse({ ok: true }); return false; }
    if (msg.type === "panelCommand") {
      for (const m of modules) {
        const r = m.handleCommand?.(msg.command);
        if (r !== undefined) {
          r.then((data) => sendResponse({ ok: true, data }), (e) => sendResponse({ ok: false, error: String(e?.message ?? e) }));
          return true;
        }
      }
      // A broadcast (tabs.sendMessage without frameId) reaches every frame and Chrome keeps the first reply, so
      // child frames with nothing to do stay silent and let the frame that can act answer.
      if (window !== window.top) return false;
      sendResponse({ ok: false, error: ctx.active ? "No active text field." : "Quill is off for this site." });
      return false;
    }
    return false;
  });
}

void main();
