// The offline extension (apps/extension) in real editor libraries: a fix must reach the editor's own copy of the
// text, not only the page, and underlines must follow edits the editor makes without an input event.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";
import { test, expect } from "./harness";
import { EDITORS, ensureEditorsBuilt, LINES, modelText, waitReady } from "./adapter-hooks";

const OFFLINE = resolve(import.meta.dirname, "../../../../apps/extension/dist");
test.skip(!existsSync(OFFLINE), "build it first: pnpm --filter @quill/extension build");
test.beforeAll(() => ensureEditorsBuilt());

async function open(url: string, run: (page: Page) => Promise<void>) {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [`--disable-extensions-except=${OFFLINE}`, `--load-extension=${OFFLINE}`],
  });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await waitReady(page);
    await page.locator(await page.evaluate(() => (window as any).__fixture.editor)).click();
    await run(page);
  } finally {
    await context.close();
  }
}
const accept = async (page: Page, fix: string) => {
  await page.locator(".quill-suggestion-card .quill-card-replacements button", { hasText: fix }).first().click();
};

// A single-line <input> is not a field the offline extension checks.
for (const ed of EDITORS.filter((e) => e.name !== "react-input" && e.name !== "notion")) {
  test(`offline, ${ed.name}: fixes and Undo change the editor's own text and nothing else`, async ({ fixture }) => {
    await open(fixture(ed.page), async (page) => {
      const first = ed.model.replace("Teh", "The");
      await accept(page, "The");
      await expect.poll(() => modelText(page)).toBe(first);
      await accept(page, "Their");
      await expect.poll(() => modelText(page)).toBe(first.replace("Thier", "Their"));
      await page.locator(".quill-undo-toast button", { hasText: "Undo" }).click();
      await expect.poll(() => modelText(page)).toBe(first);
      await page.waitForTimeout(500);
      expect(await modelText(page)).toBe(first);
    });
  });
}

for (const ed of EDITORS.filter((e) => ["prosemirror", "lexical", "slate", "draft"].includes(e.name))) {
  test(`offline, ${ed.name}: underlines follow a new line and undo`, async ({ fixture }) => {
    await open(fixture(ed.page), async (page) => {
      /** Distance from the last line's misspelling to the nearest underline. */
      const off = () => page.evaluate((line) => {
        const walk = document.createTreeWalker(document.querySelector((window as any).__fixture.editor), NodeFilter.SHOW_TEXT);
        let node = walk.nextNode() as Text;
        while (node && !node.data.includes(line)) node = walk.nextNode() as Text;
        const at = node.data.indexOf("definately");
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + "definately".length);
        const word = range.getBoundingClientRect();
        return Math.min(...[...document.querySelectorAll("[data-quill-underline]")].map((u) => {
          const b = u.getBoundingClientRect();
          return Math.abs(b.x - word.x) + Math.abs(b.bottom - word.bottom) + Math.abs(b.width - word.width);
        }));
      }, LINES[2]);
      await expect.poll(off).toBeLessThan(5);
      await page.keyboard.press("ControlOrMeta+Home");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(100);
      await expect.poll(off).toBeLessThan(5);
      await page.keyboard.press("ControlOrMeta+z");
      await page.waitForTimeout(100);
      await expect.poll(off).toBeLessThan(5);
    });
  });
}
