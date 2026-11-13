// Talk to the service worker's side-panel hub from a test, like the side panel does.
import type { BrowserContext, Page } from "@playwright/test";
import { PANEL_PORT } from "../../src/shared/messages";

/** Open a side-panel-like extension page and talk to the hub over the panel port. */
export async function panelPort(page: Page, ext: { url(p: string): string; tabIdOf(p: Page): Promise<number> }, context: BrowserContext) {
  const tabId = await ext.tabIdOf(page);
  const panel = await context.newPage();
  await panel.goto(ext.url(`popup.html`));
  await panel.evaluate(([tabId, name]) => {
    const w = window as unknown as { __port: chrome.runtime.Port; __states: unknown[]; __results: unknown[] };
    w.__states = [];
    w.__results = [];
    w.__port = chrome.runtime.connect({ name: name as string });
    w.__port.onMessage.addListener((m: { type: string; state?: unknown }) => {
      if (m.type === "state") w.__states.push(m.state);
      else w.__results.push(m);
    });
    w.__port.postMessage({ type: "subscribe", tabId });
  }, [tabId, PANEL_PORT] as const);
  return {
    tabId,
    panel,
    lastState: () => panel.evaluate(() => { const s = (window as unknown as { __states: any[] }).__states; return s[s.length - 1] ?? null; }),
    async command(command: unknown) {
      return panel.evaluate(([tabId, command]) => new Promise((resolve) => {
        const w = window as unknown as { __port: chrome.runtime.Port; __results: unknown[] };
        const n = w.__results.length;
        w.__port.postMessage({ type: "command", tabId, command });
        const t = setInterval(() => { if (w.__results.length > n) { clearInterval(t); resolve(w.__results[n]); } }, 20);
      }), [tabId, command] as const);
    },
  };
}
