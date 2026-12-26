// Shared Playwright fixtures: a Chromium with the unpacked extension loaded,
// a static server for test/fixtures, and the mock engine (or the real engine
// when QUILL_ENGINE=real).
//
//   import { test, expect } from "./harness";
//   test("x", async ({ page, fixture, ext }) => { await page.goto(fixture("basic.html")); ... });
import { test as base, expect, chromium, type BrowserContext, type Page, type ConsoleMessage, type Worker } from "@playwright/test";
import http from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createMockEngine } from "../mock-engine/server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const PKG = resolve(here, "../..");
export const FIXTURES = resolve(PKG, "test/fixtures");
export const EXT_DIR = resolve(process.env.QUILL_EXT_DIR ?? join(PKG, "dist"));
export const REAL = process.env.QUILL_ENGINE === "real";
export const REAL_ENGINE_URL = process.env.QUILL_ENGINE_URL ?? "http://127.0.0.1:8730";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".map": "application/json",
};

async function startStatic(): Promise<{ url: string; close(): Promise<void> }> {
  const server = http.createServer(async (req, res) => {
    const p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    const file = normalize(join(FIXTURES, p === "/" ? "index.html" : p));
    if (!file.startsWith(FIXTURES)) { res.writeHead(403); res.end(); return; }
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error("not a file");
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
      res.end(await readFile(file));
    } catch {
      res.writeHead(404); res.end("not found");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}

export type Mock = ReturnType<typeof createMockEngine>;
export type EngineHandle = { url: string; real: boolean; mock: Mock | null };

export type Ext = {
  id: string;
  sw: Worker;
  /** chrome-extension://<id>/<path> */
  url(path: string): string;
  /** Merge into the stored settings (chrome.storage.local "settings"). */
  setSettings(patch: Record<string, unknown>): Promise<void>;
  getSettings(): Promise<Record<string, any>>;
  /** Chrome tab id of a page (for sidepanel.html?tabId=). */
  tabIdOf(page: Page): Promise<number>;
};

type WorkerFixtures = { staticServer: { url: string }; engine: EngineHandle };
type TestFixtures = { context: BrowserContext; page: Page; ext: Ext; fixture: (path: string) => string; fakeSite: (urlGlob: string, fixturePath: string) => Promise<void> };

export const test = base.extend<TestFixtures, WorkerFixtures>({
  staticServer: [async ({}, use) => {
    const s = await startStatic();
    await use(s);
    await s.close();
  }, { scope: "worker" }],

  engine: [async ({}, use) => {
    if (REAL) { await use({ url: REAL_ENGINE_URL, real: true, mock: null }); return; }
    const mock = createMockEngine();
    const port = await mock.listen(0);
    await use({ url: `http://127.0.0.1:${port}`, real: false, mock });
    await mock.close();
  }, { scope: "worker" }],

  context: async ({ engine }, use) => {
    const userData = await mkdtemp(join(tmpdir(), "quill-pw-"));
    const context = await chromium.launchPersistentContext(userData, {
      channel: "chromium",
      headless: process.env.HEADED ? false : true,
      viewport: { width: 1280, height: 860 },
      args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`, "--no-first-run", "--no-default-browser-check"],
    });
    // Every spec also proves that pages, content scripts and the worker stay
    // free of errors. Failed requests are left out: some specs provoke them.
    const errors: string[] = [];
    const record = (m: ConsoleMessage) => {
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text());
    };
    context.on("weberror", (e) => errors.push(String(e.error())));
    context.on("console", record);
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker");
    await sw.evaluate(() => {
      self.addEventListener("unhandledrejection", (e) => console.error("Unhandled rejection in the worker:", String(e.reason)));
      self.addEventListener("error", (e) => console.error("Uncaught error in the worker:", e.message));
    });
    await sw.evaluate(async (url) => {
      // autoCorrect is off for e2e: the specs deliberately type misspellings
      // and expect them to stay (test/e2e/autocorrect.spec.ts opts back in).
      // voice is "none" so request bodies stay mode-pure (voice.spec.ts opts
      // in and asserts the voice instruction end to end).
      await chrome.storage.local.set({ settings: { engineUrl: url, autoCorrect: false, voice: "none" } });
    }, engine.url);
    if (engine.mock) {
      engine.mock.state.requests = [];
      engine.mock.state.stats.events = [];
      engine.mock.state.failNext = null;
    }
    await use(context);
    const seen = [...errors];
    await context.close();
    await rm(userData, { recursive: true, force: true }).catch(() => {});
    expect(seen, "console and uncaught errors").toEqual([]);
  },

  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
  },

  ext: async ({ context }, use) => {
    const sw = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const id = new URL(sw.url()).host;
    const ext: Ext = {
      id, sw,
      url: (p) => `chrome-extension://${id}/${p.replace(/^\//, "")}`,
      async setSettings(patch) {
        await sw.evaluate(async (patch) => {
          const cur = (await chrome.storage.local.get("settings")).settings ?? {};
          await chrome.storage.local.set({ settings: { ...cur, ...patch } });
        }, patch);
      },
      async getSettings() {
        return sw.evaluate(async () => (await chrome.storage.local.get("settings")).settings ?? {});
      },
      async tabIdOf(page) {
        const url = page.url();
        const id = await sw.evaluate(async (url) => {
          const tabs = await chrome.tabs.query({});
          return tabs.find((t) => t.url === url)?.id ?? -1;
        }, url);
        if (id < 0) throw new Error(`no tab for ${url}`);
        return id;
      },
    };
    await use(ext);
  },

  fixture: async ({ staticServer }, use) => {
    await use((p) => `${staticServer.url}/${p.replace(/^\//, "")}`);
  },

  fakeSite: async ({ context }, use) => {
    await use(async (urlGlob, fixturePath) => {
      const body = await readFile(join(FIXTURES, fixturePath));
      await context.route(urlGlob, (route) => {
        if (route.request().resourceType() === "document") return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body });
        return route.fulfill({ status: 204, body: "" });
      });
    });
  },
});

export { expect };

/** The shadow root host Quill injects into each frame. */
export const QUILL = "quill-root";
