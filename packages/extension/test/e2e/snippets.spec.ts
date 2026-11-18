// Snippets end to end — the Grammarly text-expansion counterpart. Settings
// come from the harness; no engine responses are asserted, so these run
// against both the mock and the real engine.
import type { Page } from "@playwright/test";
import { test, expect, type Ext } from "./harness";

const SNIPPETS = [
  { id: "snip-thanks", name: "Thanks", text: "Thank you so much!", shortcut: "thanks" },
  { id: "snip-addr", name: "Address", text: "12 Quill Lane, Mockville", shortcut: "addr" },
];

async function openPanel(ext: Ext, page: Page): Promise<Page> {
  const tabId = await ext.tabIdOf(page);
  const panel = await page.context().newPage();
  await panel.setViewportSize({ width: 400, height: 860 });
  await panel.goto(ext.url(`sidepanel.html?tabId=${tabId}`));
  await expect(panel.locator(".sp-app")).toBeVisible();
  return panel;
}

test("a typed ;shortcut expands through the real editing pipeline", async ({ page, ext, fixture }) => {
  await ext.setSettings({ snippets: SNIPPETS });
  await page.goto(fixture("basic.html"));
  await page.locator("#ta").click();
  // The expansion fires the moment the boundary after the token is typed;
  // the boundary character itself stays.
  await page.locator("#ta").pressSequentially("Hi there ;thanks ");
  await expect(page.locator("#ta")).toHaveValue("Hi there Thank you so much! ");

  // The caret lands after the expansion's boundary: continued typing appends
  // at the end, never inside the boundary space.
  await page.locator("#ta").pressSequentially("Bye.");
  await expect(page.locator("#ta")).toHaveValue("Hi there Thank you so much! Bye.");

  // The : sigil works too, and contenteditable goes through the same path.
  await page.locator("#ce").click();
  await page.locator("#ce").pressSequentially("note :addr ");
  await expect(page.locator("#ce")).toHaveText("note 12 Quill Lane, Mockville ");
});

test("no expansion before the boundary, for an unknown shortcut, or mid-word", async ({ page, ext, fixture }) => {
  await ext.setSettings({ snippets: SNIPPETS });
  await page.goto(fixture("basic.html"));
  await page.locator("#ta").click();
  await page.locator("#ta").pressSequentially("wait ;thanks");
  await expect(page.locator("#ta")).toHaveValue("wait ;thanks");

  await page.locator("#ta").pressSequentially("then ;nope ");
  await expect(page.locator("#ta")).toHaveValue("wait ;thanksthen ;nope ");

  await page.locator("#inp").click();
  await page.locator("#inp").pressSequentially("user;thanks ");
  await expect(page.locator("#inp")).toHaveValue("user;thanks ");
});

test("multiline snippets flatten in single-line inputs", async ({ page, ext, fixture }) => {
  await ext.setSettings({ snippets: [{ id: "snip-sign", name: "Signoff", text: "Best,\nAlex", shortcut: "sign" }] });
  await page.goto(fixture("basic.html"));
  await page.locator("#inp").click();
  await page.locator("#inp").pressSequentially("cheers ;sign ");
  await expect(page.locator("#inp")).toHaveValue("cheers Best, Alex ");
});

test("the side panel inserts a snippet at the caret", async ({ page, ext, fixture }) => {
  await ext.setSettings({ snippets: SNIPPETS });
  await page.goto(fixture("basic.html"));
  const panel = await openPanel(ext, page);
  await page.bringToFront();
  await page.locator("#ta").click();
  await page.locator("#ta").pressSequentially("Hello ");
  await panel.bringToFront();
  await panel.getByRole("tab", { name: "Insights" }).click();
  const card = panel.getByTestId("snippets");
  await expect(card).toBeVisible();
  await expect(card.locator('[data-testid="snip-insert"]')).toHaveCount(2);
  await card.locator('[data-testid="snip-insert"]').first().click();
  await expect(page.locator("#ta")).toHaveValue("Hello Thank you so much!");
});
