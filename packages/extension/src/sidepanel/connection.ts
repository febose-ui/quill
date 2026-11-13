// Side panel <-> service worker hub. Binds the panel to one tab (pinned with
// ?tabId= or following the active tab of the panel's window), keeps a
// PANEL_PORT open (reconnecting when the worker restarts) and exposes the
// latest DocState as a tiny observable store.
import type { BackgroundToPanel, DocState, PanelCommand, PanelToBackground } from "../shared/messages";
import { PANEL_PORT } from "../shared/messages";

export type PanelSnapshot = {
  /** Tab the panel shows; null until resolved. */
  tabId: number | null;
  /** URL of that tab ("" when unknown). */
  tabUrl: string;
  state: DocState | null;
  /** Port to the service worker is open. */
  connected: boolean;
  /** At least one state message arrived for the current tab. */
  received: boolean;
};

export type CommandOutcome = { kind: PanelCommand["kind"] | null; ok: boolean; error?: string; data?: unknown };

export interface PanelConnection {
  getSnapshot(): PanelSnapshot;
  subscribe(cb: (s: PanelSnapshot) => void): () => void;
  onCommandResult(cb: (r: CommandOutcome) => void): () => void;
  /** Sends a command to the content script owning the tab's state. False when not connected. */
  send(command: PanelCommand): boolean;
  start(): void;
  stop(): void;
}

export type ConnectionOptions = {
  /** Show this tab only (sidepanel.html?tabId=). */
  pinnedTabId?: number | null;
  /** First reconnect delay; doubles up to 4 s. */
  reconnectDelayMs?: number;
};

/** Parse `?tabId=` from a location search string. */
export function pinnedTabFromSearch(search: string): number | null {
  const raw = new URLSearchParams(search).get("tabId");
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** Turn the worker's flat {ok, data|error} reply into a typed outcome for the command that was sent. */
export function outcomeOf(kind: PanelCommand["kind"] | null, msg: Extract<BackgroundToPanel, { type: "commandResult" }>): CommandOutcome {
  if (!msg.ok) return { kind, ok: false, error: msg.error ?? "The page did not respond." };
  return { kind, ok: true, data: msg.data };
}

export function createPanelConnection(opts: ConnectionOptions = {}): PanelConnection {
  const pinned = opts.pinnedTabId ?? null;
  const baseDelay = opts.reconnectDelayMs ?? 250;
  let snap: PanelSnapshot = { tabId: pinned, tabUrl: "", state: null, connected: false, received: false };
  const subs = new Set<(s: PanelSnapshot) => void>();
  const resultSubs = new Set<(r: CommandOutcome) => void>();
  let port: chrome.runtime.Port | null = null;
  let running = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let delay = baseDelay;
  let windowId: number | null = null;
  // The hub answers commands in order without ids; remember what we sent.
  /** Commands sent and not answered yet, by request id (insertion order = send order). */
  const pending = new Map<number, PanelCommand["kind"]>();
  let nextRequestId = 1;
  /** The command a result belongs to: by its echoed id, else the oldest one still pending. */
  const takePending = (id: number | undefined): PanelCommand["kind"] | null => {
    const key = id !== undefined && pending.has(id) ? id : pending.keys().next().value;
    if (key === undefined) return null;
    const kind = pending.get(key)!;
    pending.delete(key);
    return kind;
  };
  const cleanups: (() => void)[] = [];

  const set = (patch: Partial<PanelSnapshot>) => {
    snap = { ...snap, ...patch };
    for (const cb of subs) cb(snap);
  };

  const post = (msg: PanelToBackground): boolean => {
    if (!port) return false;
    try { port.postMessage(msg); return true; } catch { return false; }
  };

  const refreshUrl = (tabId: number) => {
    try {
      void chrome.tabs.get(tabId).then(
        (t) => { if (snap.tabId === tabId) set({ tabUrl: t?.url ?? t?.pendingUrl ?? "" }); },
        () => { /* tab gone */ },
      );
    } catch { /* no tabs API */ }
  };

  const setTab = (tabId: number, force = false) => {
    if (snap.tabId === tabId && !force) return;
    const changed = snap.tabId !== tabId;
    set(changed ? { tabId, tabUrl: "", state: null, received: false } : {});
    refreshUrl(tabId);
    post({ type: "subscribe", tabId });
  };

  const onMessage = (msg: BackgroundToPanel) => {
    if (msg.type === "state") {
      if (msg.tabId !== snap.tabId) return;
      set({ state: msg.state, received: true });
    } else if (msg.type === "commandResult") {
      const r = outcomeOf(takePending(msg.requestId), msg);
      for (const cb of resultSubs) cb(r);
    }
  };

  const scheduleReconnect = () => {
    if (!running || retryTimer) return;
    retryTimer = setTimeout(() => { retryTimer = null; connect(); }, delay);
    delay = Math.min(delay * 2, 4000);
  };

  const connect = () => {
    if (!running) return;
    let p: chrome.runtime.Port;
    try {
      p = chrome.runtime.connect({ name: PANEL_PORT });
    } catch {
      scheduleReconnect();
      return;
    }
    port = p;
    p.onMessage.addListener(onMessage);
    p.onDisconnect.addListener(() => {
      void chrome.runtime.lastError; // read it so Chrome doesn't log "unchecked"
      if (port !== p) return;
      port = null;
      // Commands in flight will never be answered.
      const lost = [...pending.values()];
      pending.clear();
      for (const kind of lost) for (const cb of resultSubs) cb({ kind, ok: false, error: "Lost the connection to Quill. Try again." });
      set({ connected: false });
      scheduleReconnect();
    });
    delay = baseDelay;
    set({ connected: true });
    if (snap.tabId !== null) post({ type: "subscribe", tabId: snap.tabId });
  };

  const followActiveTab = async () => {
    try {
      const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (t?.id !== undefined && running) {
        if (windowId === null && t.windowId !== undefined) windowId = t.windowId;
        setTab(t.id);
      }
    } catch { /* ignore */ }
  };

  const listen = <A extends unknown[]>(ev: chrome.events.Event<(...a: A) => void> | undefined, fn: (...a: A) => void) => {
    if (!ev) return;
    ev.addListener(fn);
    cleanups.push(() => ev.removeListener(fn));
  };

  return {
    getSnapshot: () => snap,
    subscribe(cb) { subs.add(cb); return () => subs.delete(cb); },
    onCommandResult(cb) { resultSubs.add(cb); return () => resultSubs.delete(cb); },
    send(command) {
      if (snap.tabId === null || !port) return false;
      const requestId = nextRequestId++;
      const ok = post({ type: "command", tabId: snap.tabId, command, requestId });
      if (ok) pending.set(requestId, command.kind);
      return ok;
    },
    start() {
      if (running) return;
      running = true;
      connect();
      const tabs = chrome.tabs;
      listen(tabs?.onUpdated, (tabId: number, info: chrome.tabs.OnUpdatedInfo, tab?: chrome.tabs.Tab) => {
        if (tabId !== snap.tabId) return;
        if (info.url !== undefined || tab?.url) set({ tabUrl: info.url ?? tab?.url ?? snap.tabUrl });
        // Page finished loading: subscribe again so the hub asks the new content script to publish.
        if (info.status === "complete") post({ type: "subscribe", tabId });
      });
      if (pinned !== null) {
        refreshUrl(pinned);
        return;
      }
      try {
        void chrome.windows?.getCurrent?.().then((w) => { if (w?.id !== undefined) windowId = w.id; }, () => {});
      } catch { /* ignore */ }
      listen(tabs?.onActivated, (info: { tabId: number; windowId: number }) => {
        if (windowId !== null && info.windowId !== windowId) return;
        setTab(info.tabId);
      });
      listen(chrome.windows?.onFocusChanged, (wid: number) => {
        if (windowId === null || wid === windowId) void followActiveTab();
      });
      void followActiveTab();
    },
    stop() {
      running = false;
      if (retryTimer) clearTimeout(retryTimer);
      retryTimer = null;
      for (const c of cleanups.splice(0)) c();
      const p = port;
      port = null;
      try { p?.disconnect(); } catch { /* gone */ }
      set({ connected: false });
    },
  };
}
