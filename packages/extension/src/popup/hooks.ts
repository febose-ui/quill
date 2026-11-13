// Hooks shared by the popup and the options page.
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { Settings } from "../shared/settings";
import { getSettings, onSettingsChanged, updateSettings } from "../shared/settings";
import { engine } from "../shared/client";
import type { HealthResponse } from "../shared/contract";

// ------------------------------------------------------------------ settings
let queue: Promise<unknown> = Promise.resolve();

/**
 * Serialised read-modify-write: `fn` receives the freshest stored settings, so two
 * quick edits on the same page never overwrite each other.
 */
export function mutateSettings(fn: (cur: Settings) => Partial<Settings>): Promise<Settings> {
  const run = queue.then(async () => updateSettings(fn(await getSettings())));
  queue = run.catch(() => undefined);
  return run;
}

/** Resolves once every queued settings write from this page has landed in storage. */
export function settingsFlushed(): Promise<void> {
  return queue.then(() => undefined);
}

export type SettingsApi = {
  settings: Settings | null;
  /** Patch computed from the current stored settings. Resolves with the saved settings. */
  mutate(fn: (cur: Settings) => Partial<Settings>): Promise<Settings>;
  /** Bumps after every successful save made through this hook (for a "Saved" indicator). */
  savedAt: number;
};

export function useSettings(): SettingsApi {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [savedAt, setSavedAt] = useState(0);
  useEffect(() => {
    let alive = true;
    void getSettings().then((s) => { if (alive) setSettings((cur) => cur ?? s); });
    const off = onSettingsChanged((s) => { if (alive) setSettings(s); });
    return () => { alive = false; off(); };
  }, []);
  const mutate = useCallback((fn: (cur: Settings) => Partial<Settings>) => {
    // Optimistic: reflect the change right away, storage confirms via onSettingsChanged.
    setSettings((cur) => (cur ? { ...cur, ...fn(cur) } : cur));
    return mutateSettings(fn).then((s) => { setSettings(s); setSavedAt(Date.now()); return s; });
  }, []);
  return { settings, mutate, savedAt };
}

// ------------------------------------------------------------------ engine health
export type HealthState =
  | { status: "checking" }
  | { status: "ok"; health: HealthResponse }
  | { status: "down"; error: string; offline: boolean };

const MIN_RETRY_MS = 450;

/** Calls GET /health (via the service worker). Re-runs when `key` changes (e.g. the engine URL). */
export function useEngineHealth(key: unknown = null): { state: HealthState; retry(): void } {
  const [state, setState] = useState<HealthState>({ status: "checking" });
  const seq = useRef(0);
  const run = useCallback(async (minMs: number) => {
    const id = ++seq.current;
    setState({ status: "checking" });
    const t0 = Date.now();
    const res = await engine({ kind: "health" });
    // A retry that fails instantly should still visibly "try".
    const wait = minMs - (Date.now() - t0);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (id !== seq.current) return;
    if (res.ok && res.data?.ok) setState({ status: "ok", health: res.data });
    else if (res.ok) setState({ status: "down", error: "The engine answered but isn't ready.", offline: false });
    else setState({ status: "down", error: res.error, offline: !!res.offline });
  }, []);
  useEffect(() => { void run(0); }, [run, key]);
  return { state, retry: useCallback(() => void run(MIN_RETRY_MS), [run]) };
}

// ------------------------------------------------------------------ keyboard shortcuts
export type CommandInfo = { name: string; description: string; shortcut: string };

const FALLBACK_DESCRIPTIONS: Record<string, string> = {
  _execute_action: "Open the Quill popup",
  "open-sidebar": "Open the Quill sidebar",
};

export async function loadCommands(): Promise<CommandInfo[]> {
  try {
    const all = await chrome.commands.getAll();
    return all.map((c) => ({
      name: c.name ?? "",
      description: c.description || FALLBACK_DESCRIPTIONS[c.name ?? ""] || c.name || "",
      shortcut: c.shortcut ?? "",
    }));
  } catch {
    return [];
  }
}

export function useCommands(): CommandInfo[] | null {
  const [cmds, setCmds] = useState<CommandInfo[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void loadCommands().then((c) => { if (alive) setCmds(c); });
    load();
    // Shortcuts are edited on another page; refresh when the user comes back.
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", load);
    return () => { alive = false; document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", load); };
  }, []);
  return cmds;
}

/** Split a Chrome shortcut ("Alt+Shift+Q" or "⌥⇧Q") into keys for <kbd> rendering. */
export function shortcutKeys(shortcut: string): string[] {
  if (!shortcut) return [];
  if (shortcut.includes("+")) return shortcut.split("+").filter(Boolean);
  // macOS symbols come unseparated: each modifier symbol is one key, the rest is the key name.
  const mods = /^[⌘⌥⇧⌃]+/.exec(shortcut)?.[0] ?? "";
  const rest = shortcut.slice(mods.length);
  return [...mods.split(""), ...(rest ? [rest] : [])];
}

// ------------------------------------------------------------------ misc
/** True for `ms` after `stamp` changes (non-zero). */
export function useFlash(stamp: number, ms = 1400): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!stamp) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), ms);
    return () => clearTimeout(t);
  }, [stamp, ms]);
  return on;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for contexts without the async clipboard (or without focus).
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}
