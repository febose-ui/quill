import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "preact";
import { act } from "preact/test-utils";
import { classifyUrl, tabIdFromLocation, withSite } from "../../src/popup/site";
import { settingsFlushed, shortcutKeys } from "../../src/popup/hooks";
import { Popup } from "../../src/popup/Popup";
import { getSettings, updateSettings } from "../../src/shared/settings";
import { ENGINE_START_COMMAND } from "../../src/shared/engineHelp";

type AnyChrome = Record<string, any>;
const c = (globalThis as unknown as { chrome: AnyChrome }).chrome;

/** Wait until every queued settings write from the page landed in storage. */
const flushed = () => act(async () => { await settingsFlushed(); });

async function until(fn: () => boolean, ms = 2000) {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error("timed out waiting for condition");
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
}

describe("site helpers", () => {
  it("classifies URLs", () => {
    expect(classifyUrl("https://mail.google.com/mail/u/0")).toEqual({ ok: true, host: "mail.google.com" });
    expect(classifyUrl("http://127.0.0.1:5173/x")).toEqual({ ok: true, host: "127.0.0.1" });
    for (const u of ["chrome://settings", "about:blank", "brave://newtab", "edge://extensions"]) {
      const r = classifyUrl(u);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toMatch(/browser pages/);
    }
    const ext = classifyUrl("chrome-extension://abc/popup.html");
    expect(ext.ok === false && ext.reason).toMatch(/extension pages/);
    expect(classifyUrl("https://chromewebstore.google.com/detail/x").ok).toBe(false);
    expect(classifyUrl("https://chrome.google.com/webstore/detail/x").ok).toBe(false);
    expect(classifyUrl("file:///Users/me/a.html").ok).toBe(false);
    expect(classifyUrl("").ok).toBe(false);
    expect(classifyUrl(undefined).ok).toBe(false);
  });

  it("reads ?tabId", () => {
    expect(tabIdFromLocation("?tabId=42")).toBe(42);
    expect(tabIdFromLocation("?tabId=abc")).toBeNull();
    expect(tabIdFromLocation("")).toBeNull();
  });

  it("toggles a host in the disabled list", () => {
    expect(withSite(["b.com"], "a.com", false)).toEqual(["a.com", "b.com"]);
    expect(withSite(["a.com", "b.com"], "a.com", true)).toEqual(["b.com"]);
    expect(withSite(["a.com"], "a.com", false)).toEqual(["a.com"]);
  });

  it("splits shortcuts into keys", () => {
    expect(shortcutKeys("Alt+Shift+Q")).toEqual(["Alt", "Shift", "Q"]);
    expect(shortcutKeys("⌥⇧Q")).toEqual(["⌥", "⇧", "Q"]);
    expect(shortcutKeys("")).toEqual([]);
  });
});

describe("<Popup>", () => {
  let root: HTMLElement;
  let health: unknown;

  beforeEach(() => {
    c.__reset();
    root = document.createElement("div");
    document.body.appendChild(root);
    health = { ok: true, data: { ok: true, version: "9.9.9", rules: true, ai: false } };
    c.runtime.sendMessage = vi.fn(async (msg: { type: string; call: { kind: string } }) =>
      msg.type === "engine" && msg.call.kind === "health" ? health : undefined);
    c.runtime.openOptionsPage = vi.fn(async () => {});
    c.tabs.get = vi.fn(async (id: number) => ({ id, windowId: 7, url: id === 5 ? "https://www.example.org/compose" : "chrome://newtab/" }));
    c.tabs.query = vi.fn(async () => [{ id: 9, windowId: 7, url: "https://docs.example.net/a" }]);
    c.commands.getAll = vi.fn(async () => [{ name: "open-sidebar", description: "Open the Quill sidebar", shortcut: "Alt+Shift+Q" }]);
    c.sidePanel = { open: vi.fn(async () => {}) };
  });
  afterEach(() => { render(null, root); root.remove(); });

  it("shows the running engine with version and pills", async () => {
    await act(async () => { render(<Popup search="?tabId=5" />, root); });
    await until(() => root.querySelector('[data-testid="engine-status"]')?.getAttribute("data-state") === "ok");
    expect(root.textContent).toContain("Engine running · v9.9.9");
    expect(root.querySelector('[data-testid="pill-ai"]')!.textContent).toBe("AI off");
    expect(root.querySelector('[data-testid="pill-rules"]')!.textContent).toBe("Rules on");
    expect([...root.querySelectorAll('[data-testid="shortcut-hint"] kbd')].map((k) => k.textContent)).toEqual(["Alt", "Shift", "Q"]);
  });

  it("shows how to start the engine when it is offline, and Retry re-checks", async () => {
    health = { ok: false, offline: true, error: "Quill engine is not running." };
    await act(async () => { render(<Popup search="" />, root); });
    await until(() => root.querySelector('[data-testid="engine-status"]')?.getAttribute("data-state") === "down");
    expect(root.textContent).toContain("Quill engine isn't running");
    expect(root.querySelector('[data-testid="engine-help"]')!.textContent).toContain(ENGINE_START_COMMAND);
    const calls = (c.runtime.sendMessage as ReturnType<typeof vi.fn>).mock.calls.length;
    health = { ok: true, data: { ok: true, version: "1.2.3", rules: true, ai: true } };
    await act(async () => { (root.querySelector('[data-testid="engine-retry"]') as HTMLButtonElement).click(); });
    expect(root.querySelector('[data-testid="engine-status"]')!.getAttribute("data-state")).toBe("checking");
    await until(() => root.querySelector('[data-testid="engine-status"]')?.getAttribute("data-state") === "ok");
    expect((c.runtime.sendMessage as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(calls);
  });

  it("toggles the current site (from ?tabId) in settings.disabledSites", async () => {
    await act(async () => { render(<Popup search="?tabId=5" />, root); });
    await until(() => root.querySelector('[data-testid="site-row"]')?.getAttribute("data-state") === "on");
    expect(root.textContent).toContain("Check writing on www.example.org");
    await act(async () => { (root.querySelector('[data-testid="site-switch"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-testid="site-row"]')?.getAttribute("data-state") === "off");
    expect(((await flushed(), await getSettings())).disabledSites).toEqual(["www.example.org"]);
  });

  it("uses the active tab without ?tabId and explains unsupported pages", async () => {
    await act(async () => { render(<Popup search="" />, root); });
    await until(() => root.textContent!.includes("docs.example.net"));
    render(null, root);
    await act(async () => { render(<Popup search="?tabId=6" />, root); });
    await until(() => root.querySelector('[data-testid="site-row"]')?.getAttribute("data-state") === "unsupported");
    expect(root.querySelector('[data-testid="site-unsupported"]')!.textContent).toMatch(/browser pages/);
    expect((root.querySelector('[data-testid="site-row"] [role="switch"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it("saves goal chips and reflects external changes", async () => {
    await act(async () => { render(<Popup search="?tabId=5" />, root); });
    await until(() => !!root.querySelector('[data-group="formality"]'));
    await act(async () => { (root.querySelector('[data-group="formality"] [data-value="informal"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-group="formality"] [data-value="informal"]')?.getAttribute("aria-pressed") === "true");
    await act(async () => { (root.querySelector('[data-group="domain"] [data-value="email"]') as HTMLButtonElement).click(); });
    await until(() => root.querySelector('[data-group="domain"] [data-value="email"]')?.getAttribute("aria-pressed") === "true");
    const s = (await flushed(), await getSettings());
    expect(s.goals).toMatchObject({ formality: "informal", domain: "email" });

    await act(async () => { await updateSettings({ enabled: false }); });
    await until(() => root.querySelector('[data-testid="enabled-switch"]')?.getAttribute("aria-checked") === "false");
  });

  it("opens the side panel for the tab's window", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    await act(async () => { render(<Popup search="?tabId=5" />, root); });
    await until(() => root.querySelector('[data-testid="site-row"]')?.getAttribute("data-state") === "on");
    await act(async () => { (root.querySelector('[data-testid="open-sidebar"]') as HTMLButtonElement).click(); });
    await until(() => close.mock.calls.length > 0);
    expect(c.sidePanel.open).toHaveBeenCalledWith({ windowId: 7 });
    close.mockRestore();
  });
});
