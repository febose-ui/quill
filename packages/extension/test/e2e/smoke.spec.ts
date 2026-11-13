import { test, expect } from "./harness";

test("extension loads, service worker reaches the engine, content script answers", async ({ page, ext, fixture }) => {
  const health = await ext.sw.evaluate(async () => {
    const s = (await chrome.storage.local.get("settings")).settings as { engineUrl: string };
    const r = await fetch(s.engineUrl + "/health");
    return r.json();
  });
  expect(health.ok).toBe(true);
  await page.goto(fixture("basic.html"));
  const tabId = await ext.tabIdOf(page);
  await expect.poll(() => ext.sw.evaluate((id) => chrome.tabs.sendMessage(id, { type: "ping" }).catch((e) => String(e)), tabId)).toEqual({ ok: true, active: true });
});
