// "Generate a reply": the pill in empty compose boxes, the reply panel with the
// context Quill gathered from the page (Gmail thread, X post, forum post), the
// streamed draft from /reply, and Insert / Copy.
import type { Page } from "@playwright/test";
import { test, expect, QUILL } from "./harness";
import { reply as mockReply } from "../mock-engine/rules.mjs";
import { trackEngineRequests } from "./engine-requests";

const PILL = `${QUILL} .q-rw-pill`;
const PANEL = `${QUILL} .q-rw-panel`;
const RESULT = `${PANEL} .q-rw-result`;

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const fieldText = (page: Page, sel: string) => page.locator(sel).evaluate((el) =>
  el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value : (el as HTMLElement).innerText);

async function openReply(page: Page, fieldSel: string, label: string) {
  await page.locator(fieldSel).click();
  await expect(page.locator(PILL)).toBeVisible();
  await expect(page.locator(PILL)).toContainText(label);
  await page.locator(PILL).click();
  await expect(page.locator(PANEL)).toBeVisible();
}

async function contextShown(page: Page): Promise<string> {
  const ta = page.locator(`${PANEL} .q-rw-context`);
  if (!(await ta.isVisible())) await page.locator(`${PANEL} [data-action="toggle-context"]`).click();
  return ta.inputValue();
}

async function generate(page: Page, intent: string) {
  await page.locator(`${PANEL} .q-rw-intent`).fill(intent);
  await page.locator(`${PANEL} .q-rw-intent`).press("Enter");
  await expect(page.locator(RESULT)).toHaveAttribute("data-status", "done");
}

test.describe("generate a reply", () => {
  test("Gmail reply: the thread is the context (without quoted history); the draft is inserted into the reply box", async ({ page, context, fakeSite, engine }) => {
    const requests = trackEngineRequests(context, engine);
    await fakeSite("https://mail.google.com/**", "gmail.html");
    await page.goto("https://mail.google.com/mail/u/0/#inbox/FMfcgzQ");
    const BODY = '[id=":r1"]';
    await openReply(page, BODY, "Draft a reply");

    const ctx = await contextShown(page);
    expect(ctx).toContain("Could you confirm the venue booking by Thursday?");
    expect(ctx).toContain("terrace room");
    expect(ctx).not.toContain("QUOTED-HISTORY-SHOULD-NOT-APPEAR");

    const intent = "Confirm Thursday works and ask when they need the headcount";
    await generate(page, intent);
    const req = (await requests("/reply")).at(-1)!;
    expect(req.body).toMatchObject({ intent, quality: "fast", goals: { audience: "general" } });
    expect(req.body.context).toContain("venue booking");

    await page.locator(`${PANEL} [data-action="insert"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    if (engine.mock) await expect.poll(async () => norm(await fieldText(page, BODY))).toBe(norm(mockReply(req.body.context, intent)));
    else await expect.poll(async () => norm(await fieldText(page, BODY)).length).toBeGreaterThan(20);
    // The pill doesn't come back over the text that is now in the box.
    await page.waitForTimeout(300);
    await expect(page.locator(PILL)).toHaveCount(0);
  });

  test("Gmail compose: 'Write with AI' uses the subject; quick-reply chips are for replies only", async ({ page, context, fakeSite, engine }) => {
    const requests = trackEngineRequests(context, engine);
    await fakeSite("https://mail.google.com/**", "gmail.html");
    await page.goto("https://mail.google.com/mail/u/0/#inbox");
    await page.locator("#compose-btn").click();
    await page.locator('input[name="subjectbox"]').fill("Venue for the team offsite");
    const BODY = '[id=":s9"]';
    await openReply(page, BODY, "Write with AI");
    expect(await contextShown(page)).toContain("Subject: Venue for the team offsite");
    await expect(page.locator(`${PANEL} .q-rw-intent`)).toHaveAttribute("placeholder", "What should Quill write?");
    await expect(page.locator(`${PANEL} .q-rw-chip`)).toHaveCount(0);
    await generate(page, "ask everyone which of the two venues they prefer");
    expect((await requests("/reply")).at(-1)!.body.context).toContain("Venue for the team offsite");
    await page.locator(`${PANEL} [data-action="insert"]`).click();
    await expect.poll(async () => norm(await fieldText(page, BODY)).length).toBeGreaterThan(10);
  });

  test("X: replying to a post uses that post; a quick-reply chip generates right away", async ({ page, context, fakeSite, engine }) => {
    const requests = trackEngineRequests(context, engine);
    await fakeSite("https://x.com/**", "social.html");
    await page.goto("https://x.com/priyabuilds/status/1857");
    const BOX = '[data-testid="tweetTextarea_0"]';
    await openReply(page, BOX, "Write with AI");
    const ctx = await contextShown(page);
    expect(ctx).toContain("We just open-sourced our tiny offline-first notes app.");
    expect(ctx).not.toContain("Congrats! Starred it already.");
    await page.locator(`${PANEL} .q-rw-chip[data-intent="Thank them"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "done");
    expect((await requests("/reply")).at(-1)!.body).toMatchObject({ intent: "Thank them" });
    await page.locator(`${PANEL} [data-action="insert"]`).click();
    await expect.poll(async () => norm(await fieldText(page, BOX)).length).toBeGreaterThan(5);
  });

  test("forum textarea: the post being answered is the context, page chrome is not", async ({ page, fixture, context, engine }) => {
    const requests = trackEngineRequests(context, engine);
    await page.goto(fixture("rewrite-forum.html"));
    await openReply(page, "#reply", "Write with AI");
    const ctx = await contextShown(page);
    expect(ctx).toContain("Does the app support offline sync?");
    expect(ctx).not.toContain("Hidden menu text that must never be used");
    const intent = "Say thanks, it works on my laptop too";
    await generate(page, intent);
    const req = (await requests("/reply")).at(-1)!;
    await page.locator(`${PANEL} [data-action="insert"]`).click();
    if (engine.mock) await expect.poll(() => fieldText(page, "#reply")).toBe(mockReply(req.body.context, intent).trim());
    else await expect.poll(async () => (await fieldText(page, "#reply")).trim().length).toBeGreaterThan(10);
    // Native undo removes the inserted draft.
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => fieldText(page, "#reply")).toBe("");
  });

  test("Copy, an empty intent hint, Edit goes back, and Esc closes and hides the pill until the box is focused again", async ({ page, fixture, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(fixture("rewrite-forum.html"));
    await openReply(page, "#reply", "Write with AI");
    // Generate with nothing to say: a hint, no request.
    await page.locator(`${PANEL} [data-action="generate"]`).click();
    await expect(page.locator(`${PANEL} .q-rw-hint`)).toBeVisible();
    await generate(page, "Thank them");
    await page.locator(`${PANEL} [data-action="copy"]`).click();
    await expect(page.locator(`${PANEL} [data-action="copy"]`)).toHaveAttribute("data-done", "");
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    expect(clip.trim().length).toBeGreaterThan(5);
    expect(await fieldText(page, "#reply")).toBe("");
    // Edit returns to the form with the intent kept.
    await page.locator(`${PANEL} [data-action="back"]`).click();
    await expect(page.locator(`${PANEL} .q-rw-intent`)).toHaveValue("Thank them");
    // Esc closes; focus is back in the box; the pill stays away until the box is focused again.
    await page.keyboard.press("Escape");
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("reply");
    await page.waitForTimeout(250);
    await expect(page.locator(PILL)).toHaveCount(0);
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.locator("#reply").click();
    await expect(page.locator(PILL)).toBeVisible();
  });

  test("the pill only shows in empty multi-line boxes", async ({ page, fixture }) => {
    await page.goto(fixture("basic.html"));
    await page.locator("#inp").click();
    await page.waitForTimeout(250);
    await expect(page.locator(PILL)).toHaveCount(0);
    await page.locator("#ta").click();
    await expect(page.locator(PILL)).toBeVisible();
    await page.keyboard.type("Hello there, this already has text.");
    await expect(page.locator(PILL)).toHaveCount(0);
  });
});
