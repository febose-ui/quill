// "Current site" logic for the popup: which tab the popup is about, whether Quill
// can run there, and toggling it in settings.disabledSites.
import type { Settings } from "../shared/settings";

export type SiteInfo =
  | { kind: "site"; host: string; url: string; tabId?: number; windowId?: number }
  | { kind: "unsupported"; reason: string; url: string; tabId?: number; windowId?: number };

const BROWSER_SCHEMES = ["chrome:", "chrome-untrusted:", "edge:", "brave:", "opera:", "vivaldi:", "about:", "devtools:", "view-source:"];
const STORE_HOSTS = ["chromewebstore.google.com", "microsoftedge.microsoft.com"];

/** Decide whether Quill can check writing on a page, from its URL alone. Pure. */
export function classifyUrl(url: string | undefined): { ok: true; host: string } | { ok: false; reason: string } {
  if (!url) return { ok: false, reason: "There's no web page open in this tab." };
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, reason: "There's no web page open in this tab." };
  }
  if (BROWSER_SCHEMES.includes(u.protocol)) {
    return { ok: false, reason: "Quill can't run on browser pages like settings, new tabs or about: pages." };
  }
  if (u.protocol === "chrome-extension:" || u.protocol === "moz-extension:") {
    return { ok: false, reason: "Quill doesn't check writing inside extension pages." };
  }
  if (u.protocol === "file:") {
    return { ok: false, reason: "Local files can't be switched on or off per site." };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, reason: "Quill only works on regular web pages." };
  }
  if (STORE_HOSTS.includes(u.hostname) || (u.hostname === "chrome.google.com" && u.pathname.startsWith("/webstore"))) {
    return { ok: false, reason: "Browsers don't let extensions run on the extension store." };
  }
  if (!u.hostname) return { ok: false, reason: "Quill only works on regular web pages." };
  return { ok: true, host: u.hostname };
}

/** `popup.html?tabId=123` targets that tab (used by tests and when opened from elsewhere). */
export function tabIdFromLocation(search: string): number | null {
  const v = new URLSearchParams(search).get("tabId");
  if (v === null || !/^\d+$/.test(v)) return null;
  return Number(v);
}

/** Find the tab the popup is about and describe it. */
export async function resolveSite(search: string = location.search): Promise<SiteInfo> {
  let tab: chrome.tabs.Tab | undefined;
  const forced = tabIdFromLocation(search);
  try {
    if (forced !== null) tab = await chrome.tabs.get(forced);
    else [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = undefined;
  }
  const url = tab?.pendingUrl || tab?.url || "";
  const c = classifyUrl(url);
  const base = { url, tabId: tab?.id, windowId: tab?.windowId };
  return c.ok ? { kind: "site", host: c.host, ...base } : { kind: "unsupported", reason: c.reason, ...base };
}

export function siteEnabledIn(s: Pick<Settings, "disabledSites">, host: string): boolean {
  return !s.disabledSites.includes(host);
}

/** Pure: the new disabledSites list after switching `host` on or off. */
export function withSite(list: readonly string[], host: string, enabled: boolean): string[] {
  const rest = list.filter((h) => h !== host);
  return enabled ? rest : [...rest, host].sort((a, b) => a.localeCompare(b));
}
