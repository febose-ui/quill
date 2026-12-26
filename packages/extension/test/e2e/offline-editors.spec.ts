// The offline extension (apps/extension) in real editor libraries: a fix must reach the editor's own copy of the
// text, not only the page, and underlines must follow edits the editor makes without an input event.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Page, type Worker } from "@playwright/test";
import { test, expect } from "./harness";
import { EDITORS, ensureEditorsBuilt, LINES, modelText, waitReady } from "./adapter-hooks";

const OFFLINE = resolve(import.meta.dirname, "../../../../apps/extension/dist");
test.skip(!existsSync(OFFLINE), "build it first: pnpm --filter @quill/extension build");
test.beforeAll(() => ensureEditorsBuilt());

async function open(url: string, run: (page: Page, worker: Worker) => Promise<void>) {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [`--disable-extensions-except=${OFFLINE}`, `--load-extension=${OFFLINE}`],
  });
  try {
    const page = await context.newPage();
    await page.goto(url);
    await waitReady(page);
    await page.locator(await page.evaluate(() => (window as any).__fixture.editor)).click();
    await run(page, context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker")));
  } finally {
    await context.close();
  }
}
const accept = async (page: Page, fix: string) => {
  await page.locator(".quill-suggestion-card .quill-card-replacements button", { hasText: fix }).first().click();
};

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

test("offline: a rewrite from the panel keeps links, bold text and lists, and can be taken back", async ({ fixture }) => {
  await open(fixture("editors/plain-p.html"), async (page, worker) => {
    const html = `<p>We utilize the <a href="https://x.test/">new plan</a> in order to <b>ship on time</b>.</p><ul><li>Furthermore, it is <i>very</i> good.</li></ul>`;
    const editor = page.locator(await page.evaluate(() => (window as any).__fixture.editor));
    await editor.evaluate((el, html) => { el.innerHTML = html; }, html);
    const rewrite = (from: string, to: string) => worker.evaluate(async ([from, to]) => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      await chrome.tabs.sendMessage(tab!.id!, { type: "REPLACE_DOCUMENT", expectedText: from, text: to }).catch(() => {});
    }, [from, to] as const);
    const now = () => editor.evaluate((el) => el.innerHTML.replaceAll("&nbsp;", " "));
    const before = "We utilize the new plan in order to ship on time.\nFurthermore, it is very good.";
    const after = "We use the new plan to ship on time.\nAlso, it is very good.";
    await rewrite(before, after);
    await expect.poll(now).toBe(html.replace("utilize", "use").replace(" in order", "").replace("Furthermore", "Also"));
    await rewrite(after, before);
    await expect.poll(now).toBe(html);
  });
});

test("offline, react-input: a fix lands, and underlines sit under the words, also centred and scrolled", async ({ fixture }) => {
  await open(fixture("editors/react-input.html"), async (page) => {
    const input = page.locator(await page.evaluate(() => (window as any).__fixture.editor));
    /** Furthest the underline of a word is from the word, found by asking the browser which character is drawn there. */
    const under = () => input.evaluate((el: HTMLInputElement) => {
      const box = el.getBoundingClientRect();
      const lines = [...document.querySelectorAll("[data-quill-underline]")].map((u) => u.getBoundingClientRect())
        .filter((b) => b.left > box.left + 2 && b.right < box.right - 2);
      return lines.map((b) => {
        const at = (x: number) => document.caretPositionFromPoint(x, box.top + box.height / 2)?.offset ?? -1;
        return el.value.slice(at(b.left + 1), at(b.right - 1));
      });
    });
    const inside = () => input.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const text = parseFloat(getComputedStyle(el).fontSize);
      return [...document.querySelectorAll("[data-quill-underline]")].map((u) => u.getBoundingClientRect())
        .every((b) => Math.abs(b.bottom - (box.top + box.height / 2)) < text);
    });
    await expect.poll(under).toEqual(["Thier", "recieve", "alot", "wierd"]);
    expect(await inside()).toBe(true);
    await input.evaluate((el) => { el.style.textAlign = "center"; el.style.height = "80px"; el.style.fontSize = "20px"; });
    await expect.poll(inside).toBe(true);
    await expect.poll(async () => (await under()).slice(0, 2)).toEqual(["Thier", "recieve"]);
    await input.evaluate((el) => { el.style.width = "300px"; });
    await page.keyboard.press("End");
    await expect.poll(async () => (await under()).at(-1)).toBe("wierd");
    await accept(page, "Their");
    await expect.poll(() => modelText(page)).toBe(LINES[1].replace("Thier", "Their"));
  });
});

for (const ed of EDITORS.filter((e) => ["react-textarea", "react-input", "slate", "draft", "plain-p"].includes(e.name))) {
  test(`offline, ${ed.name}: a closed card stays closed until an underlined word is clicked`, async ({ fixture }) => {
    await open(fixture(ed.page), async (page) => {
      const card = page.locator(".quill-suggestion-card");
      await expect(card).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(card).toHaveCount(0);
      await page.keyboard.type(" ok");
      await page.waitForTimeout(1000);
      await expect(card).toHaveCount(0);

      const word = await page.evaluate(() => {
        const lines = [...document.querySelectorAll("[data-quill-underline]")].map((u) => u.getBoundingClientRect());
        const b = lines.sort((x, y) => x.top - y.top || x.left - y.left)[1]!;
        return { x: b.left + b.width / 2, y: b.top - 5 };
      });
      await page.mouse.click(word.x, word.y);
      await expect(card.locator(".quill-card-original")).toHaveText(ed.name === "react-input" ? "recieve" : "Thier");
      await page.keyboard.type("x");
      await expect(card).toBeVisible();
    });
  });
}
