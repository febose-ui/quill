// Every Quill screen, light and dark, against the axe-core WCAG A/AA and best-practice rules.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { test, expect, QUILL } from "./harness";

const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

/** Violations as readable lines. `scope` limits the scan to Quill's own elements on somebody else's page. */
async function violations(page: Page, scope?: string): Promise<string[]> {
  // Animations fade text in, and half-faded text has no meaningful contrast.
  await page.waitForFunction((sel) => {
    const root = sel ? document.querySelector(sel)!.shadowRoot! : document;
    return root.getAnimations().every((a) => a.playState === "finished" || a.effect?.getTiming().iterations === Infinity);
  }, scope);
  // Injected over the protocol: the extension pages' own security policy refuses script tags.
  // The experimental name-mismatch rule is off: it reads "Clarity: 1" as different from a visible "Clarity 1".
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Runtime.evaluate", { expression: AXE });
  const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", {
    awaitPromise: true, returnByValue: true,
    expression: `axe.run(${scope ? JSON.stringify(scope) : "document"}, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"], rules: { region: { enabled: ${!scope} }, "label-content-name-mismatch": { enabled: false } } })
      .then((r) => ({ passes: r.passes.length, bad: r.violations.flatMap((v) => v.nodes.map((n) => v.id + " " + JSON.stringify(n.target) + " " + (n.failureSummary ?? "").split("\\n").slice(1).join(" "))) }))`,
  });
  await cdp.detach();
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  const { passes, bad } = result.value as { passes: number; bad: string[] };
  expect(passes, "axe found something to check").toBeGreaterThan(3);
  return bad;
}

const TEXT = "I recieve teh letters in order to utilize them very good. We went home.";

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test("side panel, popup and settings", async ({ page, ext, fixture, context, engine }) => {
      await ext.setSettings({ theme, dictionary: ["Quillon"], snippets: [{ id: "a", name: "Sign-off", text: "Best", shortcut: "sig" }] } as never);
      await page.goto(fixture("basic.html"));
      await page.click("#ta");
      await page.keyboard.insertText(TEXT);
      const p = await context.newPage();
      await p.setViewportSize({ width: 380, height: 900 });
      await p.goto(ext.url(`sidepanel.html?tabId=${await ext.tabIdOf(page)}`));
      await expect(p.locator(".sp-card").first()).toBeVisible();
      expect(await violations(p), "suggestions").toEqual([]);
      await p.locator(".sp-card-head").first().click();
      expect(await violations(p), "open suggestion").toEqual([]);
      await p.getByRole("tab", { name: "Insights" }).click();
      expect(await violations(p), "insights").toEqual([]);

      await p.goto(ext.url("popup.html"));
      await expect(p.getByTestId("open-sidebar")).toBeVisible();
      expect(await violations(p), "popup").toEqual([]);
      await p.setViewportSize({ width: 1100, height: 900 });
      await p.goto(ext.url("options.html"));
      await expect(p.getByTestId("engine-test")).toBeVisible();
      expect(await violations(p), "settings").toEqual([]);

      if (!engine.mock) return;
      await ext.setSettings({ engineUrl: "http://127.0.0.1:9" } as never);
      await p.setViewportSize({ width: 380, height: 900 });
      await p.goto(ext.url("popup.html"));
      await expect(p.locator(".p-engine.is-down")).toBeVisible();
      expect(await violations(p), "popup, engine down").toEqual([]);
      await p.goto(ext.url("sidepanel.html"));
      await expect(p.getByTestId("state-offline")).toBeVisible();
      expect(await violations(p), "side panel, engine down").toEqual([]);
    });

    test("suggestion card and rewrite panel in the page", async ({ page, ext, fixture }) => {
      await ext.setSettings({ theme } as never);
      await page.goto(fixture("basic.html"));
      await page.click("#ta");
      await page.keyboard.insertText(TEXT);
      const ul = page.locator(`${QUILL} .q-ul`).first();
      await expect(ul).toBeVisible();
      const box = (await ul.boundingBox())!;
      await page.mouse.move(box.x + 5, box.y - 5);
      await expect(page.locator(`${QUILL} .q-card`)).toBeVisible();
      expect(await violations(page, "quill-root"), "card").toEqual([]);

      await page.keyboard.press("Escape");
      await page.locator("#ta").evaluate((el: HTMLTextAreaElement) => { el.focus(); el.setSelectionRange(0, 30); });
      await page.locator(`${QUILL} .q-rw-btn`).click();
      await expect(page.locator(`${QUILL} .q-rw-panel`)).toBeVisible();
      expect(await violations(page, "quill-root"), "rewrite panel").toEqual([]);
      await page.locator(`${QUILL} .q-rw-panel [data-mode="improve"]`).click();
      await expect(page.locator(`${QUILL} .q-rw-result`)).toHaveAttribute("data-status", /done|error/);
      expect(await violations(page, "quill-root"), "rewrite result").toEqual([]);
    });
  });
}
