// Side panel e2e. The panel is opened as a normal extension page bound to the
// fixture tab with ?tabId= (chrome.sidePanel can't be opened without a user gesture).
//
// Specs tagged [inline] drive the real pipeline: typing into a page field ->
// inline content module -> DocState via the service-worker hub -> panel, and
// panel commands back into the page. They need src/content/inline to publish
// DocState and handle PanelCommands. The other specs only need the panel, the
// hub and the engine.
import type { Page } from "@playwright/test";
import { test, expect, type Ext } from "./harness";

async function openPanel(ext: Ext, page: Page): Promise<Page> {
  const tabId = await ext.tabIdOf(page);
  const panel = await page.context().newPage();
  await panel.setViewportSize({ width: 400, height: 860 });
  await panel.goto(ext.url(`sidepanel.html?tabId=${tabId}`));
  await expect(panel.locator(".sp-app")).toBeVisible();
  return panel;
}

const card = (panel: Page, original: string) => panel.locator(".sp-card", { has: panel.locator(".sp-card-preview .sp-from", { hasText: new RegExp(`^${original}$`) }) });

test.describe("side panel", () => {
  test("shows the empty state and the page host before any field is used", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await expect(panel.getByTestId("state-nofield")).toContainText("Click into any text box and start writing — Quill will check as you type.");
    await expect(panel.getByTestId("host")).toHaveText("127.0.0.1");
    await expect(panel.getByTestId("score")).toHaveAttribute("aria-label", "Overall score not available yet");
  });

  test("goals edited in the panel persist to chrome.storage", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await panel.getByRole("tab", { name: "Insights" }).click();
    const formality = panel.getByRole("radiogroup", { name: "Formality" });
    await expect(formality.getByRole("radio", { name: "Neutral" })).toHaveAttribute("aria-checked", "true");
    await formality.getByRole("radio", { name: "Formal", exact: true }).click();
    await panel.getByRole("radiogroup", { name: "Domain" }).getByRole("radio", { name: "Email" }).click();
    // Keyboard: arrow right inside the Intent radiogroup moves Inform -> Describe.
    await panel.getByRole("radiogroup", { name: "Intent" }).getByRole("radio", { name: "Inform" }).focus();
    await panel.keyboard.press("ArrowRight");
    await expect.poll(async () => (await ext.getSettings()).goals).toEqual({ audience: "general", formality: "formal", domain: "email", intent: "describe" });
    await expect(panel.locator('[data-goal="formality"] .sp-goal-help')).toContainText("Polished");

    await panel.reload();
    await panel.getByRole("tab", { name: "Insights" }).click();
    await expect(panel.getByRole("radiogroup", { name: "Formality" }).getByRole("radio", { name: "Formal", exact: true })).toHaveAttribute("aria-checked", "true");
    await expect(panel.getByRole("radiogroup", { name: "Domain" }).getByRole("radio", { name: "Email" })).toHaveAttribute("aria-checked", "true");
  });

  test("weekly stats render from the engine", async ({ page, ext, fixture, engine }) => {
    test.skip(engine.real, "exact numbers come from the mock engine");
    for (const category of ["correctness", "correctness", "clarity"]) {
      const r = await fetch(`${engine.url}/stats/event`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "accepted", category }) });
      expect(r.ok).toBe(true);
    }
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await panel.getByRole("tab", { name: "Insights" }).click();
    const weekly = panel.getByTestId("weekly");
    await expect(weekly.locator('[data-tile="accepted"] .sp-tile-value')).toHaveText("3");
    await expect(weekly.locator('[data-tile="words"] .sp-tile-label')).toHaveText("Words checked");
    await expect(weekly.locator('[data-tile="streak"] .sp-tile-label')).toHaveText("Day streak");
    await expect(weekly.locator('[data-category="correctness"] .sp-bar-value')).toHaveText("2");
    await expect(weekly.locator('[data-category="clarity"] .sp-bar-value')).toHaveText("1");
    await expect(weekly.locator('[data-category="correctness"] .sp-bar-fill')).toHaveAttribute("style", /width: 100%/);
    await expect(weekly.locator('[data-category="engagement"] .sp-bar-fill')).toHaveAttribute("style", /width: 0%/);
  });

  test("weekly stats render from any engine", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await panel.getByRole("tab", { name: "Insights" }).click();
    await expect(panel.getByTestId("weekly").locator('[data-tile="accepted"] .sp-tile-value')).toHaveText(/^\d[\d,]*$/);
    await expect(panel.getByTestId("weekly").locator(".sp-bar-row")).toHaveCount(4);
  });

  test("offline: explains how to start the engine; Retry re-checks; recovers once the engine is reachable", async ({ page, ext, fixture, engine }) => {
    await ext.setSettings({ engineUrl: "http://127.0.0.1:1" });
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    const card = panel.getByTestId("state-offline");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Quill engine isn’t running");
    await expect(card).toContainText("pnpm --filter engine start");
    await expect(card).toContainText("http://127.0.0.1:1");
    await expect(panel.getByTestId("score")).toHaveAttribute("aria-label", "Overall score not available yet");
    // Still offline: Retry asks the engine again and keeps the card.
    await panel.getByTestId("retry").click();
    await expect(card).toBeVisible();
    await expect(panel.getByTestId("retry")).toHaveText("Retry");
    // Pointing Quill at a running engine re-checks health by itself.
    await ext.setSettings({ engineUrl: engine.url });
    await expect(card).toBeHidden();
    await expect(panel.getByTestId("state-nofield")).toBeVisible();
  });

  test("site disabled: explains and turns Quill back on for the site", async ({ page, ext, fixture }) => {
    await ext.setSettings({ disabledSites: ["127.0.0.1", "example.org"] });
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await expect(panel.getByTestId("state-disabled")).toContainText("Quill is off for 127.0.0.1");
    await panel.getByTestId("enable-site").click();
    await expect.poll(async () => (await ext.getSettings()).disabledSites).toEqual(["example.org"]);
    await expect(panel.getByTestId("state-nofield")).toBeVisible();
    // The content script restarts on the settings change.
    const tabId = await ext.tabIdOf(page);
    await expect.poll(() => ext.sw.evaluate((id) => chrome.tabs.sendMessage(id, { type: "ping" }).catch((e) => String(e)), tabId)).toEqual({ ok: true, active: true });
  });

  test("follows the theme setting", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await ext.setSettings({ theme: "dark" });
    await expect(panel.locator("html")).toHaveAttribute("data-theme", "dark");
    const bg = await panel.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(23, 24, 28)");
    await ext.setSettings({ theme: "system" });
    await expect(panel.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  });

  // ------------------------------------------------------------------ [inline]
  test("[inline] typed text shows grouped suggestions; Accept fixes the page", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter.");
    await panel.bringToFront();

    await expect(card(panel, "recieve")).toBeVisible({ timeout: 10_000 });
    await expect(card(panel, "teh")).toBeVisible();
    await expect(card(panel, "teh")).toHaveAttribute("data-category", "correctness");
    await expect(panel.getByRole("button", { name: /^Correctness: \d+$/ })).toBeVisible();
    await expect(panel.getByTestId("fix-all")).toContainText(/Fix all correctness \(\d+\)/);
    await expect(panel.getByTestId("host")).toHaveText("127.0.0.1");

    const teh = card(panel, "teh");
    await teh.locator(".sp-card-head").click();
    await expect(teh.locator(".sp-card-head")).toHaveAttribute("aria-expanded", "true");
    await expect(teh.locator(".sp-repl").first()).toHaveText("the");
    await expect(teh.getByRole("button", { name: "Add to dictionary" })).toBeVisible();
    await teh.getByRole("button", { name: "Accept" }).click();
    await expect(page.locator("#ta")).toHaveValue("I recieve the letter.");
    await expect(card(panel, "teh")).toHaveCount(0);
    await expect(card(panel, "recieve")).toBeVisible();
  });

  test("[inline] keyboard: Enter expands, D dismisses, A accepts", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter.");
    await panel.bringToFront();
    await expect(card(panel, "teh")).toBeVisible({ timeout: 10_000 });

    const first = panel.locator(".sp-card-head").first();
    await first.focus();
    await expect(first).toBeFocused();
    await panel.keyboard.press("Enter");
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await panel.keyboard.press("Escape");
    await expect(first).toHaveAttribute("aria-expanded", "false");
    // Cards are ordered by position: recieve, then teh.
    await expect(panel.locator(":focus")).toHaveText(/recieve/);
    await panel.keyboard.press("ArrowDown");
    await expect(panel.locator(":focus")).toHaveText(/teh/);
    await panel.keyboard.press("d");
    await expect(card(panel, "teh")).toHaveCount(0);
    await expect(page.locator("#ta")).toHaveValue("I recieve teh letter.");
    await expect(panel.locator(":focus")).toHaveText(/recieve/);
    await panel.keyboard.press("a");
    await expect(page.locator("#ta")).toHaveValue("I receive teh letter.");
  });

  test("[inline] Fix all correctness applies every fix with one click", async ({ page, ext, fixture, engine }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter.");
    await panel.bringToFront();
    await expect(panel.getByTestId("fix-all")).toBeVisible({ timeout: 10_000 });
    await panel.getByTestId("fix-all").click();
    await expect(panel.locator(".sp-hint")).toHaveText("Press Ctrl/Cmd+Z in the text box to undo");
    await expect(page.locator("#ta")).toHaveValue("I receive the letter.");
    // A real engine may still have style notes on the corrected text; correctness must be clear.
    if (engine.real) await expect(panel.locator('.sp-card[data-category="correctness"]')).toHaveCount(0, { timeout: 20_000 });
    else await expect(panel.getByTestId("state-clean")).toContainText("Looking sharp — no issues found.", { timeout: 10_000 });
    await expect(panel.getByTestId("score")).toHaveAttribute("aria-label", /Overall score \d+ out of 100/);
  });

  test("[inline] Learn more, text stats and tone come from the checked text", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter. It was very good.");
    await panel.bringToFront();
    const c = card(panel, "teh");
    await expect(c).toBeVisible({ timeout: 10_000 });
    await c.locator(".sp-card-head").click();
    await c.getByRole("button", { name: "Learn more" }).click();
    await expect(c.locator(".sp-explain p")).toHaveText(/\S/);

    await panel.getByRole("tab", { name: "Insights" }).click();
    await expect(panel.locator('[data-stat="words"] dd')).toHaveText("8");
    await expect(panel.locator('[data-stat="sentences"] dd')).toHaveText("2");
    await expect(panel.locator('[data-stat="chars"] dd')).toHaveText("39");
    await expect(panel.locator('[data-stat="reading"] dd')).toHaveText("< 1 min");
    await expect(panel.getByTestId("readability")).toContainText(/\d+\/100/, { timeout: 10_000 });
    await expect(panel.locator(".sp-tone").first()).toBeVisible();
  });
});
