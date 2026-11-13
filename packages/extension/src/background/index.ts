// Quill service worker: the only place that talks to the engine. Also the hub
// between content scripts (one per frame) and the side panel.
import type {
  BackgroundToContent, BackgroundToPanel, ContentToBackground, DocState, PanelToBackground, StreamStart,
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
function broadcast(tabId: number) {
  const state = tabs.get(tabId)?.state ?? null;
  const msg: BackgroundToPanel = { type: "state", tabId, state };
  for (const p of panels) if (p.tabId === tabId) { try { p.port.postMessage(msg); } catch { /* closed */ } }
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
  if (info.status === "loading" && info.url) { tabs.delete(tabId); broadcast(tabId); }
});

async function sendToTab(tabId: number, msg: BackgroundToContent, frameId?: number): Promise<unknown> {
  return chrome.tabs.sendMessage(tabId, msg, frameId !== undefined ? { frameId } : undefined);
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
        port.postMessage({ type: "state", tabId: msg.tabId, state: cur?.state ?? null } satisfies BackgroundToPanel);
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
            port.postMessage(out);
          })
          .catch((e) => port.postMessage({ type: "commandResult", ok: false, error: String(e?.message ?? e), requestId: msg.requestId } satisfies BackgroundToPanel));
      }
    });
  }
});
