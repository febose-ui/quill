// The offline extension (apps/extension) in embedded frames and web components.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, test, expect, type BrowserContext, type Frame, type Page } from "@playwright/test";

const OFFLINE = resolve(import.meta.dirname, "../../../../apps/extension/dist");
test.skip(!existsSync(OFFLINE), "build it first: pnpm --filter @quill/extension build");

const PAGE = "http://127.0.0.1:9778/x";
const TEXT = "I like teh plan.";
const AREA = `<textarea class="f" style="width:400px;height:60px"></textarea>`;
const RICH = `<div class="f" contenteditable style="width:400px;height:60px;border:1px solid"></div>`;
const BODY = `<!doctype html><title>t</title>
  <iframe id="same" src="/inner"></iframe><iframe id="cross" src="http://localhost:9778/inner"></iframe>
  <iframe id="written"></iframe><x-area id="area"></x-area><x-rich id="rich"></x-rich>
  <script>
    document.getElementById("written").contentDocument.body.innerHTML = ${JSON.stringify(AREA)};
    for (const [name, html] of ${JSON.stringify([["x-area", AREA], ["x-rich", RICH]])}) customElements.define(name, class extends HTMLElement {
      constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = html; }
    });
  </script>`;

let context: BrowserContext;
let page: Page;
test.beforeEach(async () => {
  context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    args: [`--disable-extensions-except=${OFFLINE}`, `--load-extension=${OFFLINE}`],
  });
  await context.route(/:9778\//, (r) => r.fulfill({ contentType: "text/html", body: r.request().url().endsWith("/inner") ? `<!doctype html>${AREA}` : BODY }));
  page = await context.newPage();
  await page.goto(PAGE);
});
test.afterEach(() => context.close());

const underlines = (frame: Frame) => frame.locator("[data-quill-underline]").count();
const frameOf = async (id: string) => (await (await page.locator(`#${id}`).elementHandle())!.contentFrame())!;

for (const id of ["same", "cross", "written", "area", "rich"]) {
  test(`${id}: a fix can be accepted and undone`, async () => {
    const framed = ["same", "cross", "written"].includes(id);
    const frame = framed ? await frameOf(id) : page.mainFrame();
    const field = framed ? frame.locator(".f") : page.locator(`#${id} .f`);
    const text = () => field.evaluate((el) => ("value" in el ? (el as HTMLTextAreaElement).value : el.textContent!.replace(/\u00a0/g, " ")));
    await field.click();
    await page.keyboard.type(TEXT);
    await expect.poll(() => underlines(frame)).toBe(1);
    await frame.locator(".quill-card-replacements button").first().dispatchEvent("click");
    await expect.poll(text).toBe("I like the plan.");
    await expect.poll(() => underlines(frame)).toBe(0);
    await frame.locator(".quill-undo-toast button", { hasText: "Undo" }).dispatchEvent("click");
    await expect.poll(text).toBe(TEXT);
  });
}

test("a fix from the panel changes only the frame last written in", async () => {
  const [a, b] = [await frameOf("same"), await frameOf("cross")];
  for (const frame of [a, b]) {
    await frame.locator(".f").click();
    await page.keyboard.type(TEXT);
    await expect.poll(() => underlines(frame)).toBe(1);
  }
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/sidepanel/sidepanel.html`);
  await panel.evaluate((message) => chrome.runtime.sendMessage(message), { type: "APPLY_REPLACEMENT", ruleId: "spelling", start: 7, end: 10, value: "the" });
  await expect(b.locator(".f")).toHaveValue("I like the plan.");
  await page.waitForTimeout(300);
  await expect(a.locator(".f")).toHaveValue(TEXT);
});

test("the hidden frame Google Docs types into is left alone", async () => {
  await context.route("https://docs.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><iframe id="keys"></iframe><script>document.getElementById("keys").contentDocument.body.innerHTML = ${JSON.stringify(RICH)}</script>` }));
  await page.goto("https://docs.google.com/document/d/1/edit");
  const keys = await frameOf("keys");
  await keys.locator(".f").click();
  await page.keyboard.type(TEXT);
  await page.waitForTimeout(1500);
  expect(await underlines(keys)).toBe(0);
});
