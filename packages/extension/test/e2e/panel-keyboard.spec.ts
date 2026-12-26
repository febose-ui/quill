// The side panel with only a keyboard: focus never falls back to the top of the page.
import type { Page } from "@playwright/test";
import { test, expect, type Ext } from "./harness";

const TEXT = "I recieve teh letters in order to utilize them very good. We went home.";

async function openPanel(page: Page, ext: Ext, fixture: (n: string) => string) {
  await page.goto(fixture("basic.html"));
  await page.click("#ta");
  await page.keyboard.insertText(TEXT);
  const p = await page.context().newPage();
  await p.goto(ext.url(`sidepanel.html?tabId=${await ext.tabIdOf(page)}`));
  await expect(p.locator(".sp-card")).toHaveCount(4);
  return p;
}
const focused = (p: Page) => p.evaluate(() => {
  const a = document.activeElement!;
  return a.classList.contains("sp-card-head") ? "card" : a.id || a.tagName;
});

test("accepting every suggestion with A moves from card to card and ends on the tab", async ({ page, ext, fixture }) => {
  const p = await openPanel(page, ext, fixture);
  await p.locator(".sp-card-head").first().focus();
  for (let left = 3; left >= 0; left--) {
    await p.keyboard.press("a");
    await expect(p.locator(".sp-card")).toHaveCount(left);
    // The re-check replaces the remaining cards; focus has to survive that too.
    await p.waitForTimeout(900);
    expect(await focused(p), `${left} left`).toBe(left ? "card" : "sp-tab-s");
  }
  await expect(page.locator("#ta")).not.toHaveValue(/recieve|teh|in order to|very good/);
});

test("Fix all from the keyboard moves to the first card left", async ({ page, ext, fixture }) => {
  const p = await openPanel(page, ext, fixture);
  await p.getByTestId("fix-all").focus();
  await p.keyboard.press("Enter");
  await expect(p.locator(".sp-card")).toHaveCount(2);
  await expect.poll(() => focused(p)).toBe("card");
});

test("clicking away is respected: cards that change later do not take focus back", async ({ page, ext, fixture }) => {
  const p = await openPanel(page, ext, fixture);
  await p.locator(".sp-card-head").first().focus();
  await p.locator(".sp-name").click();
  expect(await focused(p)).toBe("BODY");
  await page.bringToFront();
  await page.locator("#ta").fill("We went home.");
  await expect(p.locator(".sp-card")).toHaveCount(0);
  await p.waitForTimeout(300);
  expect(await focused(p)).toBe("BODY");
});
