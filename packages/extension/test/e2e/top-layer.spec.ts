// Fields in modal dialogs, popovers and full-screen elements: the browser draws
// these above every z-index and blocks clicks on anything outside them.
import type { Page } from "@playwright/test";
import { test, expect, QUILL, REAL } from "./harness";

const URL = "http://127.0.0.1:9777/x";
const TEXT = "I recieve teh letters. We went home.";
const OPEN: Record<string, (page: Page) => Promise<unknown>> = {
  modal: (page) => page.evaluate(() => (document.getElementById("modal") as HTMLDialogElement).showModal()),
  popover: (page) => page.evaluate(() => document.getElementById("popover")!.showPopover()),
  fullscreen: (page) => page.click("#go"),
};

test.beforeEach(async ({ page }) => {
  const box = `<textarea style="width:400px;height:60px"></textarea>`;
  await page.route(URL, (r) => r.fulfill({
    contentType: "text/html",
    body: `<!doctype html><title>t</title><textarea id="behind" style="width:400px;height:60px"></textarea>
      <dialog id="modal" style="width:440px;height:90px;overflow:auto">${box}</dialog>
      <div id="popover" popover style="width:440px;height:90px;overflow:auto">${box}</div>
      <div id="fullscreen" style="background:#fff">${box}</div>
      <button id="go" onclick="document.getElementById('fullscreen').requestFullscreen()">Full screen</button>
      <div style="height:2000px"></div>`,
  }));
  await page.goto(URL);
});

async function openCard(page: Page, field: string) {
  await page.click(field);
  await page.keyboard.insertText(TEXT);
  // The field in the closed dialog keeps its underlines, hidden, for when it opens again.
  const ul = page.locator(`${QUILL} .q-ul[data-original="recieve"]`).filter({ visible: true });
  await expect(ul).toBeVisible();
  await page.waitForTimeout(300);
  const b = (await ul.boundingBox())!;
  const f = (await page.locator(field).boundingBox())!;
  expect(b.x).toBeGreaterThan(f.x);
  expect(b.y).toBeGreaterThan(f.y);
  expect(b.y).toBeLessThan(f.y + f.height);
  await page.mouse.move(b.x + 8, b.y - 5);
  await expect(page.locator(`${QUILL} .q-card`)).toBeVisible();
}
const accept = (page: Page) => page.locator(`${QUILL} .q-card .q-primary`).click({ timeout: 3000 });

for (const [how, open] of Object.entries(OPEN)) {
  test(`${how}: a suggestion can be seen and accepted, and Quill returns to the page afterwards`, async ({ page }) => {
    await open(page);
    await openCard(page, `#${how} textarea`);
    await accept(page);
    await expect(page.locator(`#${how} textarea`)).toHaveValue("I receive teh letters. We went home.");
    if (how === "popover") await expect(page.locator("#popover")).toBeVisible();

    await page.evaluate(() => {
      (document.getElementById("modal") as HTMLDialogElement).close();
      document.getElementById("popover")!.hidePopover();
      return document.fullscreenElement ? document.exitFullscreen() : undefined;
    });
    await openCard(page, "#behind");
    await accept(page);
    await expect(page.locator("#behind")).toHaveValue("I receive teh letters. We went home.");
    expect(await page.evaluate(() => document.querySelector("quill-root")!.parentElement!.tagName)).toBe("HTML");
  });
}

test("a dialog the page throws away does not take Quill with it", async ({ page }) => {
  await OPEN.modal!(page);
  await openCard(page, "#modal textarea");
  await page.evaluate(() => document.getElementById("modal")!.remove());
  await openCard(page, "#behind");
  await accept(page);
  await expect(page.locator("#behind")).toHaveValue("I receive teh letters. We went home.");
});

test("Escape closes Quill's panel first and the dialog second", async ({ page }) => {
  test.skip(REAL, "needs the mock engine's rewrite");
  await OPEN.modal!(page);
  const field = page.locator("#modal textarea");
  await field.click();
  await page.keyboard.insertText(TEXT);
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 22));
  await page.locator(`${QUILL} .q-rw-btn`).click({ timeout: 3000 });
  const panel = page.locator(`${QUILL} .q-rw-panel`);
  await panel.locator('[data-mode="improve"]').click();
  await expect(page.locator(`${QUILL} .q-rw-result`)).toHaveAttribute("data-status", "done");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(field).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field).toBeHidden();
});
