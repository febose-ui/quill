// "Undo all": one click takes back a whole Fix all / Accept all, exactly, or
// refuses and says why. Uses the mock engine's fixed suggestions.
import type { Page } from "@playwright/test";
import { test, expect, QUILL, type Ext } from "./harness";
import { EDITORS, ensureEditorsBuilt, modelText, waitReady } from "./adapter-hooks";
import { panelPort } from "./panel-port";

test.beforeAll(async ({}, info) => {
  info.setTimeout(180_000);
  await ensureEditorsBuilt();
});
test.beforeEach(({ engine }) => { test.skip(engine.real, "suggestion texts are mock-engine specific"); });

const ORIGINAL = "I recieve teh letter tomorow and alot of mail.";

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  return errors;
}

async function openPanel(ext: Ext, page: Page) {
  const tabId = await ext.tabIdOf(page);
  const panel = await page.context().newPage();
  await panel.setViewportSize({ width: 320, height: 720 });
  await panel.goto(ext.url(`sidepanel.html?tabId=${tabId}`));
  return panel;
}

const text = (page: Page, sel: string) =>
  page.$eval(sel, (el) => ("value" in el ? (el as HTMLTextAreaElement).value : (el as HTMLElement).innerText));

for (const sel of ["#ta", "#ce"]) {
  test(`Undo all restores the exact text in ${sel} and the suggestions come back`, async ({ page, ext, fixture }) => {
    const errors = watchErrors(page);
    await page.goto(fixture("basic.html"));
    await page.click(sel);
    const original = `👩‍🎓 日本語 ${ORIGINAL} 🇵🇹 seperate`;
    await page.keyboard.insertText(original);
    const panel = await openPanel(ext, page);
    const panelErrors = watchErrors(panel);
    const fixAll = panel.getByTestId("fix-all");
    await expect(fixAll).toBeVisible({ timeout: 10_000 });
    const label = await fixAll.innerText();
    await fixAll.click();
    await expect(panel.getByTestId("undo-all")).toBeVisible();
    await expect.poll(() => text(page, sel)).not.toContain("teh");

    await panel.getByTestId("undo-all").click();
    await expect.poll(() => text(page, sel)).toBe(original);
    await expect(panel.getByTestId("undo-all-bar")).toHaveCount(0);
    await expect(fixAll).toHaveText(label.replace(/\s+/g, " ").trim(), { timeout: 10_000 });
    expect([...errors, ...panelErrors]).toEqual([]);
  });
}

test("the hover card's Accept all can be undone from the side panel", async ({ page, ext, fixture }) => {
  await page.goto(fixture("basic.html"));
  await page.click("#ta");
  await page.keyboard.insertText(ORIGINAL);
  await expect(page.locator(`${QUILL} .q-ul`).first()).toBeVisible();
  const box = (await page.locator(`${QUILL} .q-ul[data-original="teh"]`).first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y - 4);
  await page.locator(`${QUILL} button`, { hasText: /accept all/i }).click();
  await expect(page.locator("#ta")).not.toHaveValue(/teh/);
  const panel = await openPanel(ext, page);
  await panel.getByTestId("undo-all").click();
  await expect(page.locator("#ta")).toHaveValue(ORIGINAL);
});

test("refuses, says why and leaves the text alone when it changed since", async ({ page, ext, fixture }) => {
  await page.goto(fixture("basic.html"));
  await page.click("#ta");
  await page.keyboard.insertText(ORIGINAL);
  const panel = await openPanel(ext, page);
  await panel.getByTestId("fix-all").click();
  await expect(panel.getByTestId("undo-all")).toBeVisible();
  await page.bringToFront();
  await page.click("#ta");
  await page.keyboard.press("End");
  await page.keyboard.insertText(" Thanks!");
  const edited = await page.inputValue("#ta");
  await panel.bringToFront();
  await panel.getByTestId("undo-all").click();
  await expect(panel.locator(".sp-toast")).toContainText("The text changed since Fix all");
  expect(await page.inputValue("#ta")).toBe(edited);
});

test("undoing by hand withdraws the offer", async ({ page, ext, fixture }) => {
  await page.goto(fixture("basic.html"));
  await page.click("#ta");
  await page.keyboard.insertText("I recieve letters.");
  const panel = await openPanel(ext, page);
  await panel.getByTestId("fix-all").click();
  await expect(panel.getByTestId("undo-all")).toBeVisible();
  await page.bringToFront();
  await page.click("#ta");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#ta")).toHaveValue("I recieve letters.");
  await expect(panel.getByTestId("undo-all-bar")).toHaveCount(0);
  await expect(panel.getByTestId("fix-all")).toBeVisible();
});

test("the offer ends after 20 seconds and a late undo is refused", async ({ page, ext, fixture, context }) => {
  test.setTimeout(60_000);
  await page.goto(fixture("basic.html"));
  await page.click("#ta");
  await page.keyboard.insertText("I recieve letters.");
  const p = await panelPort(page, ext, context);
  await expect.poll(async () => (await p.lastState())?.suggestions.length ?? 0).toBeGreaterThan(0);
  expect(await p.command({ kind: "fixAll", category: "correctness" })).toMatchObject({ ok: true });
  await expect.poll(async () => (await p.lastState())?.undoBatch?.count).toBe(1);
  const { id } = (await p.lastState()).undoBatch;
  await expect.poll(async () => (await p.lastState())?.undoBatch ?? null, { timeout: 25_000 }).toBeNull();
  expect(await p.command({ kind: "undoFixAll", batchId: id })).toMatchObject({ ok: false });
  expect(await page.inputValue("#ta")).toBe("I receive letters.");
});

test("auto-correct does not re-fix what Undo all put back", async ({ page, ext, fixture, context, engine }) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture("basic.html"));
  await page.click("#ta");
  await page.keyboard.insertText("I recieve  teh letter");
  const p = await panelPort(page, ext, context);
  await expect.poll(async () => (await p.lastState())?.suggestions.length ?? 0).toBeGreaterThan(1);
  expect(engine.mock).not.toBeNull();
  await p.command({ kind: "fixAll", category: "correctness" });
  await expect.poll(async () => (await p.lastState())?.undoBatch?.count ?? 0).toBeGreaterThan(1);
  expect(await p.command({ kind: "undoFixAll", batchId: (await p.lastState()).undoBatch.id })).toMatchObject({ ok: true });
  expect(await page.inputValue("#ta")).toBe("I recieve  teh letter");
});

for (const ed of EDITORS) {
  test(`${ed.name}: Fix all then Undo all leaves DOM and model as they were`, async ({ page, ext, fixture, context }) => {
    const errors = watchErrors(page);
    await page.goto(fixture(ed.page));
    await waitReady(page);
    const before = await modelText(page);
    await page.locator(await page.evaluate(() => (window as any).__fixture.editor as string)).first().click();
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => (await p.lastState())?.suggestions.filter((s: any) => s.category === "correctness").length ?? 0, { timeout: 15_000 }).toBeGreaterThan(1);
    const res = (await p.command({ kind: "fixAll", category: "correctness" })) as { ok: boolean; data: { applied: number } };
    expect(res.data.applied).toBeGreaterThan(1);
    await expect.poll(() => modelText(page)).not.toBe(before);
    await expect.poll(async () => (await p.lastState())?.undoBatch?.count).toBe(res.data.applied);
    expect(await p.command({ kind: "undoFixAll", batchId: (await p.lastState()).undoBatch.id })).toMatchObject({ ok: true, data: { undone: res.data.applied } });
    await expect.poll(() => modelText(page)).toBe(before);
    expect(errors).toEqual([]);
  });
}

for (const ed of EDITORS) {
  test(`${ed.name}: typing goes on where the writer was after Fix all and Undo all`, async ({ page, ext, fixture, context }) => {
    await page.goto(fixture(ed.page));
    await waitReady(page);
    await page.locator(await page.evaluate(() => (window as any).__fixture.editor as string)).first().click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.type(" Next");
    const p = await panelPort(page, ext, context);
    const batch = async () => (await p.lastState())?.undoBatch ?? null;
    await expect.poll(async () => (await p.lastState())?.suggestions.filter((s: any) => s.category === "correctness").length ?? 0, { timeout: 15_000 }).toBeGreaterThan(1);
    expect(await p.command({ kind: "fixAll", category: "correctness" })).toMatchObject({ ok: true });
    await expect.poll(batch).not.toBeNull();
    await page.waitForTimeout(100);
    await page.keyboard.type("Q");
    await expect.poll(() => modelText(page), "after Fix all").toContain("NextQ");
    await page.keyboard.press("Backspace");
    await expect.poll(batch).not.toBeNull();
    expect(await p.command({ kind: "undoFixAll", batchId: (await batch()).id })).toMatchObject({ ok: true });
    await page.waitForTimeout(100);
    await page.keyboard.type("Q");
    await expect.poll(() => modelText(page), "after Undo all").toContain("NextQ");
  });
}
