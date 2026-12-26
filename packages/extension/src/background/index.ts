// Quill service worker: the only place that talks to the engine. Also the hub
// between content scripts (one per frame) and the side panel.
import type {
  BackgroundToContent, BackgroundToPanel, ContentToBackground, DocState, GdocsExportResponse, PanelToBackground, StreamStart,
} from "../shared/messages";
import { PANEL_PORT, STREAM_PORT } from "../shared/messages";
import { getSettings } from "../shared/settings";
import { CATEGORY_META, worstCategory } from "../shared/categories";
import { callEngine, streamEngine } from "./engine";

type TabEntry = { frameId: number; state: DocState | null; at: number };
const tabs = new Map<number, TabEntry>();
const panels = new Set<{ port: chrome.runtime.Port; tabId: number | null }>();

async function engineUrl(): Promise<string> {
  return (await getSettings()).engineUrl;
}

// ---------------------------------------------------------------- side panel setup
chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel?.setOptions?.({ path: "sidepanel.html", enabled: true });
  void chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: false });
});

async function openSidePanel(tab: { id?: number; windowId?: number } | undefined): Promise<boolean> {
  if (!tab) return false;
  try {
    if (tab.id !== undefined) await chrome.sidePanel.open({ tabId: tab.id });
    else if (tab.windowId !== undefined) await chrome.sidePanel.open({ windowId: tab.windowId });
    return true;
  } catch {
    // sidePanel.open needs a user gesture; fall back to the window if the tab-level call failed.
    try {
      if (tab.windowId !== undefined) { await chrome.sidePanel.open({ windowId: tab.windowId }); return true; }
    } catch { /* ignore */ }
    return false;
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "open-sidebar") {
    if (tab) void openSidePanel(tab);
    else void chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => openSidePanel(t));
  }
});

// ---------------------------------------------------------------- toolbar badge
function updateActionBadge(tabId: number, state: DocState | null) {
  const n = state?.suggestions.length ?? 0;
  const worst = state ? worstCategory(state.suggestions) : null;
  void chrome.action.setBadgeText({ tabId, text: n > 0 ? String(n > 99 ? "99+" : n) : "" }).catch(() => {});
  if (worst) void chrome.action.setBadgeBackgroundColor({ tabId, color: CATEGORY_META[worst].color }).catch(() => {});
}

// ---------------------------------------------------------------- hub
/** Post to a panel that may have closed while the page was answering. */
function postToPanel(port: chrome.runtime.Port, msg: BackgroundToPanel) {
  try { port.postMessage(msg); } catch { /* panel closed */ }
}

function broadcast(tabId: number) {
  const state = tabs.get(tabId)?.state ?? null;
  const msg: BackgroundToPanel = { type: "state", tabId, state };
  for (const p of panels) if (p.tabId === tabId) postToPanel(p.port, msg);
}

function setTabState(tabId: number, frameId: number, state: DocState | null) {
  const cur = tabs.get(tabId);
  if (state === null) {
    // Only the frame that owns the current state may clear it.
    if (cur && cur.frameId !== frameId) return;
    tabs.set(tabId, { frameId, state: null, at: Date.now() });
  } else {
    tabs.set(tabId, { frameId, state, at: Date.now() });
  }
  updateActionBadge(tabId, tabs.get(tabId)!.state);
  broadcast(tabId);
}

chrome.tabs.onRemoved.addListener((tabId) => tabs.delete(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== "loading") return;
  // A page that only changed its address (pushState, #hash) is still there and answers;
  // one that is gone or reloading does not, and its suggestions go with it.
  const owner = tabs.get(tabId)?.frameId;
  setTabState(tabId, owner ?? 0, null);
  tabs.delete(tabId);
  if (owner !== undefined) void sendToTab(tabId, { type: "requestState" }, owner).catch(() => {});
});

/** Chrome's tabs.sendMessage errors are developer-speak; the panel shows this text to the writer. */
function friendlySendError(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  if (/message channel closed|message port closed/i.test(m)) return "The page reloaded or navigated before Quill finished. Try again.";
  if (/Receiving end does not exist|Could not establish connection/i.test(m)) return "Quill isn’t running in this tab yet. Reload the page and try again.";
  return m;
}

async function sendToTab(tabId: number, msg: BackgroundToContent, frameId?: number): Promise<unknown> {
  return chrome.tabs.sendMessage(tabId, msg, frameId !== undefined ? { frameId } : undefined);
}

/** Only Docs' own plain-text export: the worker must not become a general fetch proxy for pages. */
const GDOCS_EXPORT_RE = /^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/[\w-]+\/export\?format=txt$/;

async function fetchGdocsExport(url: string): Promise<GdocsExportResponse> {
  if (!GDOCS_EXPORT_RE.test(url)) return { ok: false, error: "Not a Google Docs export URL." };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { credentials: "include", cache: "no-store", redirect: "follow", signal: ctrl.signal });
    return { ok: true, status: res.status, contentType: res.headers.get("content-type") ?? "", finalUrl: res.url, text: res.ok ? await res.text() : "" };
  } catch (e) {
    if (ctrl.signal.aborted) return { ok: false, error: "timed out" };
    // A network error here, with host permissions, usually means Site access was narrowed to "On click".
    return { ok: false, error: `${String((e as Error)?.message ?? e)}; check that Quill's Site access allows docs.google.com` };
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onMessage.addListener((msg: ContentToBackground, sender, sendResponse) => {
  switch (msg.type) {
    case "engine": {
      void (async () => sendResponse(await callEngine(await engineUrl(), msg.call)))();
      return true;
    }
    case "openSidePanel": {
      void openSidePanel(sender.tab).then((ok) => sendResponse({ ok }));
      return true;
    }
    case "docState": {
      if (sender.tab?.id !== undefined) setTabState(sender.tab.id, sender.frameId ?? 0, msg.state);
      sendResponse({ ok: true });
      return false;
    }
    case "gdocsExport": {
      void fetchGdocsExport(msg.url).then(sendResponse);
      return true;
    }
    case "focusChanged": {
      sendResponse({ ok: true });
      return false;
    }
  }
  return false;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === STREAM_PORT) {
    const ctrl = new AbortController();
    port.onDisconnect.addListener(() => ctrl.abort());
    port.onMessage.addListener((start: StreamStart) => {
      void (async () => {
        await streamEngine(await engineUrl(), start, (m) => { try { port.postMessage(m); } catch { ctrl.abort(); } }, ctrl.signal);
      })();
    });
    return;
  }
  if (port.name === PANEL_PORT) {
    const entry = { port, tabId: null as number | null };
    panels.add(entry);
    port.onDisconnect.addListener(() => panels.delete(entry));
    port.onMessage.addListener((msg: PanelToBackground) => {
      if (msg.type === "subscribe") {
        entry.tabId = msg.tabId;
        const cur = tabs.get(msg.tabId);
        postToPanel(port, { type: "state", tabId: msg.tabId, state: cur?.state ?? null });
        // The worker may have restarted and lost state: ask every frame to republish.
        if (!cur) void sendToTab(msg.tabId, { type: "requestState" }).catch(() => {});
      } else if (msg.type === "command") {
        const cur = tabs.get(msg.tabId);
        void sendToTab(msg.tabId, { type: "panelCommand", command: msg.command }, cur?.frameId)
          .then((reply) => {
            // The content script answers {ok, data} or {ok: false, error}; pass that on flat.
            const r = reply as { ok?: boolean; data?: unknown; error?: string } | undefined;
            const requestId = msg.requestId;
            const out: BackgroundToPanel = !r || typeof r !== "object"
              ? { type: "commandResult", ok: false, error: "The page did not respond.", requestId }
              : r.ok === false
                ? { type: "commandResult", ok: false, error: r.error ?? "The page could not do that.", requestId }
                : { type: "commandResult", ok: true, data: r.data, requestId };
            postToPanel(port, out);
          })
          .catch((e) => postToPanel(port, { type: "commandResult", ok: false, error: friendlySendError(e), requestId: msg.requestId }));
      }
    });
  }
});
