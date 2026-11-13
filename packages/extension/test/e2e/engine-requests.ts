// What the engine was asked, in a way that works for both engines: the mock
// records requests (GET /__mock/requests); with the real engine the bodies are
// captured from the extension service worker's fetches to the engine URL.
import type { BrowserContext } from "@playwright/test";
import type { EngineHandle } from "./harness";

export type EngineRequest = { path: string; body: any };

export function trackEngineRequests(context: BrowserContext, engine: EngineHandle) {
  const seen: EngineRequest[] = [];
  if (engine.real) {
    const base = new URL(engine.url);
    context.on("request", (req) => {
      const u = new URL(req.url());
      if (u.host !== base.host || req.method() !== "POST") return;
      let body: any = null;
      try { body = req.postDataJSON(); } catch { body = null; }
      seen.push({ path: u.pathname, body });
    });
  }
  return async (path: string): Promise<EngineRequest[]> => {
    if (engine.mock) {
      const all = (await (await fetch(`${engine.url}/__mock/requests`)).json()) as EngineRequest[];
      return all.filter((r) => r.path === path);
    }
    return seen.filter((r) => r.path === path);
  };
}
