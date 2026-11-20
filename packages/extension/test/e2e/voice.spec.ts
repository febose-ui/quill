// Writing voice end to end: the chosen voice rides along on every AI rewrite
// and drafted reply, the Academic preset snaps the goals (so checking turns
// academic too), and the panel exposes an Academic chip.
import type { Page } from "@playwright/test";
import { test, expect, type Ext } from "./harness";
import { rewrite as mockRewrite } from "../mock-engine/rules.mjs";

/** Focus a field and select its whole value (input/textarea). */
async function selectAll(page: Page, sel: string) {
  await page.locator(sel).evaluate((el) => {
    (el as HTMLInputElement).focus();
    (el as HTMLInputElement).setSelectionRange(0, (el as HTMLInputElement).value.length);
  });
}

async function openPanel(ext: Ext, page: Page): Promise<Page> {
  const tabId = await ext.tabIdOf(page);
  const panel = await page.context().newPage();
  await panel.setViewportSize({ width: 400, height: 860 });
  await panel.goto(ext.url(`sidepanel.html?tabId=${tabId}`));
  await expect(panel.locator(".sp-app")).toBeVisible();
  return panel;
}

test("the human voice (the default) rides along on every rewrite", async ({ page, ext, fixture, engine }) => {
  // Asserts the mock engine's recorded request bodies.
  test.skip(engine.real, "mock-engine assertions");
  await ext.setSettings({ voice: "human" });
  await page.goto(fixture("rewrite-fields.html"));
  const sel = "I recieve teh package yesterday and it was very good.";
  await page.locator("#ta").click();
  await page.locator("#ta").fill(sel);
  await selectAll(page, "#ta");
  await page.locator("quill-root .q-rw-btn").click();
  await page.locator('quill-root .q-rw-panel [data-mode="improve"]').click();
  await expect(page.locator("quill-root .q-rw-panel .q-rw-result")).toHaveAttribute("data-status", "done");
  const reqs = (await (await fetch(`${engine.url}/__mock/requests`)).json()) as { path: string; body: { instruction?: string } }[];
  const last = reqs.filter((r) => r.path === "/rewrite").at(-1)!;
  expect(last.body.instruction).toContain("natural human voice");
});

test("the Academic preset snaps the voice, the goals and the checking", async ({ page, ext, fixture }) => {
  await page.goto(fixture("basic.html"));
  const panel = await openPanel(ext, page);
  await panel.getByRole("tab", { name: "Insights" }).click();
  const goals = panel.getByTestId("goals");
  // e2e contexts start at "none" (see the harness); the shipped "human"
  // default is pinned by the settings unit tests.
  await expect(goals.locator('[data-goal="voice"] [data-value="none"]')).toHaveAttribute("aria-checked", "true");

  // One click: academic voice + academic goals.
  await goals.locator('[data-goal="voice"] [data-value="academic"]').click();
  await expect.poll(async () => {
    const s = await ext.getSettings();
    return [s.voice, s.goals?.audience, s.goals?.formality, s.goals?.domain];
  }).toEqual(["academic", "expert", "formal", "academic"]);
  await expect(goals.locator('[data-goal="voice"] [data-value="academic"]')).toHaveAttribute("aria-checked", "true");
  await expect(goals.locator('[data-goal="formality"] [data-value="formal"]')).toHaveAttribute("aria-checked", "true");

  // Default clears the voice and leaves the goals as chosen.
  await goals.locator('[data-goal="voice"] [data-value="none"]').click();
  await expect.poll(async () => (await ext.getSettings()).voice).toBe("none");
  await expect.poll(async () => (await ext.getSettings()).goals?.domain).toBe("academic");
});

test("academic voice: the instruction reaches rewrites and drafted replies, and the panel gets an Academic chip", async ({ page, ext, fixture, engine }) => {
  // Asserts the mock engine's recorded request bodies.
  test.skip(engine.real, "mock-engine assertions");
  await ext.setSettings({ voice: "academic" });
  await page.goto(fixture("rewrite-fields.html"));
  const sel = "thanks for teh update";
  await page.locator("#inp").click();
  await page.locator("#inp").fill(sel);
  await selectAll(page, "#inp");
  await page.locator("quill-root .q-rw-btn").click();
  const panel = page.locator("quill-root .q-rw-panel");
  // The academic chip streams like any mode; the style chip names the voice.
  await expect(panel.locator('[data-mode="academic"]')).toBeVisible();
  await panel.locator('[data-mode="academic"]').click();
  await expect(page.locator("quill-root .q-rw-panel .q-rw-result")).toHaveAttribute("data-status", "done");
  if (engine.mock) {
    const out = page.locator("quill-root .q-rw-panel .q-rw-out");
    await expect(out).toHaveText(mockRewrite(sel, "academic"));
  }
  await page.locator("quill-root .q-rw-panel [data-action='back']").click();

  // Every rewrite carries the scholarly instruction — and the style chip exposes it by name.
  await expect(panel.locator('[data-mode="sound-like-me"]')).toHaveText("Academic voice");
  await panel.locator('[data-mode="improve"]').click();
  await expect(page.locator("quill-root .q-rw-panel .q-rw-result")).toHaveAttribute("data-status", "done");
  let reqs = (await (await fetch(`${engine.url}/__mock/requests`)).json()) as { path: string; body: { instruction?: string; mode?: string } }[];
  const rw = reqs.filter((r) => r.path === "/rewrite").at(-1)!;
  expect(rw.body.mode).toBe("improve");
  expect(rw.body.instruction).toContain("scholarly register");

  // A drafted reply carries the same voice.
  await page.keyboard.press("Escape");
  await page.locator("#ta").click();
  await page.locator("#ta").fill("");
  const pill = page.locator("quill-root .q-rw-pill");
  await expect(pill).toBeVisible();
  await pill.click();
  await page.locator("quill-root .q-rw-panel .q-rw-intent").fill("thanks for the update");
  await page.locator("quill-root .q-rw-panel .q-rw-intent").press("Enter");
  await expect(page.locator("quill-root .q-rw-panel .q-rw-result")).toHaveAttribute("data-status", "done");
  reqs = (await (await fetch(`${engine.url}/__mock/requests`)).json()) as { path: string; body: { instruction?: string } }[];
  const replyReq = reqs.filter((r) => r.path === "/reply").at(-1)!;
  expect(replyReq.body.instruction).toContain("scholarly register");
});
