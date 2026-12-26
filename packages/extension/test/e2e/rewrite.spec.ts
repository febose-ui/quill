// "Rewrite with AI": selection button, panel, streaming preview, apply actions.
import type { Page } from "@playwright/test";
import { test, expect, QUILL, type EngineHandle } from "./harness";
import { rewrite as mockRewrite } from "../mock-engine/rules.mjs";
import { trackEngineRequests, type EngineRequest } from "./engine-requests";

const BTN = `${QUILL} .q-rw-btn`;
const PANEL = `${QUILL} .q-rw-panel`;
const RESULT = `${PANEL} .q-rw-result`;

const TA_TEXT = "I recieve teh package yesterday and it was very good. Second sentence stays the same.";
const MODES = ["improve", "shorten", "expand", "summarize", "humanize", "academic", "formal", "casual", "confident", "friendly", "simplify"] as const;

/** Focus a field and select the first occurrence of `text` in it (value fields or a single text node in contenteditable). */
async function selectText(page: Page, selector: string, text: string) {
  await page.locator(selector).evaluate(async (el, text) => {
    (el as HTMLElement).focus();
    // Collapse first, like a user starting a new drag: re-selecting the exact same
    // range is a no-op that fires no selectionchange.
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.setSelectionRange(0, 0);
    else getSelection()!.collapse(el, 0);
    await new Promise((r) => setTimeout(r, 150));
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const i = el.value.indexOf(text);
      if (i < 0) throw new Error(`"${text}" not in field`);
      el.setSelectionRange(i, i + text.length);
      return;
    }
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const i = (n as Text).data.indexOf(text);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + text.length);
      const s = getSelection()!;
      s.removeAllRanges();
      s.addRange(r);
      return;
    }
    throw new Error(`"${text}" not in field`);
  }, text);
}

async function openPanel(page: Page, selector: string, text: string) {
  await selectText(page, selector, text);
  await expect(page.locator(BTN)).toBeVisible();
  await page.locator(BTN).click();
  await expect(page.locator(PANEL)).toBeVisible();
  // Let the open animation finish before anyone measures the panel.
  await page.locator(PANEL).evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
}

async function runMode(page: Page, mode: string) {
  await page.locator(`${PANEL} [data-mode="${mode}"]`).click();
  await expect(page.locator(RESULT)).toHaveAttribute("data-status", "done");
}

const outText = (page: Page) => page.evaluate(() => document.querySelector("quill-root")?.shadowRoot?.querySelector(".q-rw-out")?.textContent ?? "");

/** Requests the engine received in this test (mock log or service-worker capture). */
let requests: (engine: EngineHandle, path: string) => Promise<EngineRequest[]>;
test.beforeEach(async ({ context, engine }) => {
  const get = trackEngineRequests(context, engine);
  requests = (_engine, path) => get(path);
});

const value = (page: Page, sel: string) => page.locator(sel).evaluate((el) => (el as HTMLTextAreaElement).value);
const blocks = (page: Page, sel: string) => page.locator(sel).evaluate((el) => Array.from(el.children).map((c) => c.textContent));

test.beforeEach(async ({ engine }) => {
  if (engine.mock) engine.mock.state.streamDelayMs = 12;
});

test.describe("selection button", () => {
  test("appears for a selection in textarea, input and contenteditable, and hides when it collapses, on blur and on Esc", async ({ page, fixture }) => {
    await page.goto(fixture("rewrite-fields.html"));
    const btn = page.locator(BTN);

    await selectText(page, "#ta", "recieve teh package");
    await expect(btn).toBeVisible();
    // Next to the end of the selection: inside the textarea's horizontal extent, under the first line.
    const b = (await btn.boundingBox())!;
    const ta = (await page.locator("#ta").boundingBox())!;
    expect(b.x).toBeGreaterThan(ta.x);
    expect(b.x + b.width).toBeLessThan(ta.x + ta.width);
    expect(b.y).toBeGreaterThan(ta.y + 10);
    expect(b.y).toBeLessThan(ta.y + 80);
    await page.locator("#ta").evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 4));
    await expect(btn).toHaveCount(0);

    await selectText(page, "#inp", "teh update");
    await expect(btn).toBeVisible();
    await page.locator("h1").click();
    await expect(btn).toHaveCount(0);

    await selectText(page, "#ce", "definately ship");
    await expect(btn).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(btn).toHaveCount(0);

    // A single character (or whitespace) is not worth a rewrite.
    await selectText(page, "#ce", "i ");
    await page.waitForTimeout(300);
    await expect(btn).toHaveCount(0);
  });

  test("real mouse and keyboard selections show it; pressing it does not steal focus", async ({ page, fixture }) => {
    await page.goto(fixture("rewrite-fields.html"));
    const btn = page.locator(BTN);
    const ta = (await page.locator("#ta").boundingBox())!;
    // Drag across the first words of the textarea.
    await page.mouse.move(ta.x + 14, ta.y + 20);
    await page.mouse.down();
    await page.mouse.move(ta.x + 140, ta.y + 22, { steps: 6 });
    await expect(btn).toHaveCount(0); // not while dragging
    await page.mouse.up();
    await expect(btn).toBeVisible();

    // Keyboard selection in the input.
    await page.locator("#inp").click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await expect(btn).toBeVisible();

    const bb = (await btn.boundingBox())!;
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await page.mouse.down();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("inp");
    expect(await page.locator("#inp").evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 40]);
    await page.mouse.up();
    await expect(page.locator(PANEL)).toBeVisible();
    await expect(page.locator(`${PANEL} [data-mode]`)).toHaveCount(11);
    await expect(page.locator(`${PANEL} .q-rw-instruction`)).toBeVisible();
  });

  test("respects the showRewrite setting", async ({ page, fixture, ext }) => {
    await page.goto(fixture("rewrite-fields.html"));
    await ext.setSettings({ showRewrite: false });
    await expect.poll(() => ext.getSettings().then((s) => s.showRewrite)).toBe(false);
    await page.waitForTimeout(150);
    await selectText(page, "#ta", "recieve teh");
    await page.waitForTimeout(400);
    await expect(page.locator(BTN)).toHaveCount(0);
    await ext.setSettings({ showRewrite: true });
    await page.waitForTimeout(150);
    await selectText(page, "#ta", "teh package");
    await expect(page.locator(BTN)).toBeVisible();
  });

  test("hides when the selection scrolls away and comes back with it", async ({ page, fixture }) => {
    await page.goto(fixture("rewrite-bottom.html"));
    await selectText(page, "#scrolly", "scrolling field");
    await expect(page.locator(BTN)).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 600));
    await expect(page.locator(BTN)).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator(BTN)).toBeVisible();
  });
});

test.describe("panel", () => {
  test("every mode streams a live preview that ends with the engine's text", async ({ page, fixture, engine }) => {
    await page.goto(fixture("rewrite-fields.html"));
    const sel = "I recieve teh package yesterday and it was very good.";
    await openPanel(page, "#ta", sel);
    for (const mode of MODES) {
      await runMode(page, mode);
      if (engine.mock) expect(await outText(page)).toBe(mockRewrite(sel, mode));
      else expect((await outText(page)).trim().length).toBeGreaterThan(0);
      await expect(page.locator(`${PANEL} [data-action="replace"]`)).toBeVisible();
      await page.locator(`${PANEL} [data-action="back"]`).click();
      await expect(page.locator(`${PANEL} [data-mode="improve"]`)).toBeVisible();
    }
    const reqs = await requests(engine, "/rewrite");
    expect(reqs.map((r) => r.body.mode)).toEqual([...MODES]);
    for (const r of reqs) {
      expect(r.body.text).toBe(sel);
      expect(r.body.quality).toBe("fast");
      expect(r.body.goals).toMatchObject({ audience: "general", formality: "neutral" });
    }
  });

  test("the preview grows as deltas arrive, with a caret, and Stop keeps the partial text", async ({ page, fixture, engine }) => {
    test.skip(engine.real, "needs the mock's stream delay");
    engine.mock!.state.streamDelayMs = 60;
    await page.goto(fixture("rewrite-fields.html"));
    const sel = "I recieve teh package yesterday and it was very good.";
    await openPanel(page, "#ta", sel);
    await page.locator(`${PANEL} [data-mode="expand"]`).click();
    const lengths: number[] = [];
    let sawCaret = false;
    for (let i = 0; i < 300; i++) {
      const s = await page.evaluate(() => {
        const sh = document.querySelector("quill-root")!.shadowRoot!;
        return { len: sh.querySelector(".q-rw-out")?.textContent?.length ?? 0, caret: !!sh.querySelector(".q-rw-caret"), status: sh.querySelector(".q-rw-result")?.getAttribute("data-status") };
      });
      lengths.push(s.len);
      sawCaret ||= s.caret;
      if (s.status === "done") break;
      await page.waitForTimeout(20);
    }
    const final = mockRewrite(sel, "expand");
    expect(await outText(page)).toBe(final);
    const distinct = new Set(lengths.filter((l) => l > 0 && l < final.length));
    expect(distinct.size).toBeGreaterThan(5);
    for (let i = 1; i < lengths.length; i++) expect(lengths[i]).toBeGreaterThanOrEqual(lengths[i - 1]);
    expect(sawCaret).toBe(true);
    await expect(page.locator(`${PANEL} .q-rw-caret`)).toHaveCount(0);

    // Stop mid-stream.
    engine.mock!.state.streamDelayMs = 120;
    await page.locator(`${PANEL} [data-action="retry"]`).click();
    await expect.poll(() => outText(page).then((t) => t.length)).toBeGreaterThan(10);
    await page.locator(`${PANEL} [data-action="stop"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "stopped");
    const partial = await outText(page);
    expect(partial.length).toBeLessThan(final.length);
    await page.waitForTimeout(500);
    expect(await outText(page)).toBe(partial);
    await expect(page.locator(`${PANEL} [data-action="replace"]`)).toBeVisible();
  });

  test("custom instruction (Enter submits) and the quality picker go into the request; quality is remembered", async ({ page, fixture, engine, ext }) => {
    await page.goto(fixture("rewrite-fields.html"));
    const sel = "Thanks for teh update";
    await openPanel(page, "#inp", sel);
    await expect(page.locator(`${PANEL} [data-quality="fast"]`)).toHaveAttribute("aria-checked", "true");
    await page.locator(`${PANEL} [data-quality="best"]`).click();
    await expect(page.locator(`${PANEL} [data-quality="best"]`)).toHaveAttribute("aria-checked", "true");
    await page.locator(`${PANEL} .q-rw-instruction`).fill("make it punchy");
    await page.locator(`${PANEL} .q-rw-instruction`).press("Enter");
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "done");
    if (engine.mock) expect(await outText(page)).toBe(mockRewrite(sel, "custom", "make it punchy"));
    let reqs = await requests(engine, "/rewrite");
    expect(reqs.at(-1)!.body).toMatchObject({ text: sel, mode: "custom", instruction: "make it punchy", quality: "best" });
    await expect.poll(() => ext.getSettings().then((s) => s.quality)).toBe("best");

    // Reopen: the last choice is the default now. Pick Think via the keyboard (arrow keys).
    await page.keyboard.press("Escape");
    await expect(page.locator(PANEL)).toHaveCount(0);
    await openPanel(page, "#inp", sel);
    await expect(page.locator(`${PANEL} [data-quality="best"]`)).toHaveAttribute("aria-checked", "true");
    await page.locator(`${PANEL} [data-quality="best"]`).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.locator(`${PANEL} [data-quality="think"]`)).toHaveAttribute("aria-checked", "true");
    await runMode(page, "improve");
    reqs = await requests(engine, "/rewrite");
    expect(reqs.at(-1)!.body).toMatchObject({ mode: "improve", quality: "think" });
    expect(reqs.at(-1)!.body.instruction).toBeUndefined();
    await expect.poll(() => ext.getSettings().then((s) => s.quality)).toBe("think");
  });

  test("keyboard: Alt+Shift+R opens it, Tab moves between controls, Enter applies, Esc closes and restores the selection", async ({ page, fixture, engine }) => {
    await page.goto(fixture("rewrite-fields.html"));
    await selectText(page, "#ta", "teh package");
    await expect(page.locator(BTN)).toBeVisible();
    await page.keyboard.press("Alt+Shift+R");
    await expect(page.locator(PANEL)).toBeVisible();
    expect(await value(page, "#ta")).toBe(TA_TEXT); // the shortcut typed nothing
    const focused = () => page.evaluate(() => {
      const a = document.querySelector("quill-root")!.shadowRoot!.activeElement as HTMLElement | null;
      return a ? a.dataset.mode ?? a.dataset.action ?? a.dataset.quality ?? a.className : null;
    });
    await expect.poll(focused).toBe("improve");
    await page.keyboard.press("Tab");
    expect(await focused()).toBe("shorten");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await focused()).toBe("close"); // header controls come before the chips
    await page.keyboard.press("Shift+Tab");
    expect(await focused()).toBe("best" === (await focused()) ? "best" : "fast");
    // Wraps around from the first control to the last.
    for (let i = 0; i < 20 && (await focused()) !== "fast"; i++) await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    // The instruction's submit button is skipped while the instruction is empty.
    expect(await focused()).toBe("q-rw-instruction");

    // Esc closes and puts the selection back in the field (without re-popping the button).
    await page.keyboard.press("Escape");
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("ta");
    expect(await page.locator("#ta").evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe("teh package");
    await page.waitForTimeout(250);
    await expect(page.locator(BTN)).toHaveCount(0);
    // Deliberately re-selecting the same text (Shift+arrows) offers the button again.
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.locator(BTN)).toBeVisible();
    expect(await page.locator("#ta").evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe("teh package");

    // Open again, run a mode with Enter and apply the result with Enter.
    await page.keyboard.press("Alt+Shift+R");
    await expect.poll(focused).toBe("improve");
    await page.keyboard.press("Enter");
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "done");
    await expect.poll(focused).toBe("replace");
    await page.keyboard.press("Enter");
    await expect(page.locator(PANEL)).toHaveCount(0);
    const out = engine.mock ? mockRewrite("teh package", "improve") : null;
    if (out) expect(await value(page, "#ta")).toBe(TA_TEXT.replace("teh package", out));
  });

  test("Esc while streaming closes the panel and cancels the stream", async ({ page, fixture, engine }) => {
    test.skip(engine.real, "needs the mock's stream delay");
    engine.mock!.state.streamDelayMs = 150;
    await page.goto(fixture("rewrite-fields.html"));
    await openPanel(page, "#ta", "teh package");
    await page.locator(`${PANEL} [data-mode="expand"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", /waiting|streaming/);
    await page.keyboard.press("Escape");
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await value(page, "#ta")).toBe(TA_TEXT);
  });

  test("clicking elsewhere on the page closes it", async ({ page, fixture }) => {
    await page.goto(fixture("rewrite-fields.html"));
    await openPanel(page, "#ta", "teh package");
    await page.locator("#outside").click();
    await expect(page.locator(PANEL)).toHaveCount(0);
  });

  test("sits below the selection, flips above at the viewport bottom, stays in the viewport and follows scroll", async ({ page, fixture }) => {
    await page.goto(fixture("rewrite-bottom.html"));
    const vp = page.viewportSize()!;

    await openPanel(page, "#ta", "review the draft");
    let p = (await page.locator(PANEL).boundingBox())!;
    const ta = (await page.locator("#ta").boundingBox())!;
    expect(p.y + p.height).toBeLessThanOrEqual(ta.y + 1); // flipped above the docked field
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.x + p.width).toBeLessThanOrEqual(vp.width);
    await expect(page.locator(PANEL)).toHaveAttribute("data-placement", "above");
    await page.keyboard.press("Escape");

    await openPanel(page, "#scrolly", "scrolling field");
    p = (await page.locator(PANEL).boundingBox())!;
    const sc = (await page.locator("#scrolly").boundingBox())!;
    expect(p.y).toBeGreaterThan(sc.y + 8);
    expect(p.y).toBeLessThan(sc.y + sc.height + 30);
    await expect(page.locator(PANEL)).toHaveAttribute("data-placement", "below");
    await page.mouse.move(600, 600);
    await page.mouse.wheel(0, 30);
    await expect.poll(async () => (await page.locator(PANEL).boundingBox())!.y).toBeLessThan(p.y - 20);
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(async () => (await page.locator(PANEL).boundingBox())!.y).toBeGreaterThanOrEqual(0);
    await expect(page.locator(PANEL)).toBeInViewport();
  });
});

test.describe("applying results", () => {
  test("Replace changes exactly the selected range and Ctrl/Meta+Z undoes it (textarea, input, contenteditable)", async ({ page, fixture, engine }) => {
    const INP = "Thanks for teh update on the launch plan";
    test.skip(engine.real, "exact text depends on the mock");
    await page.goto(fixture("rewrite-fields.html"));

    // textarea
    await openPanel(page, "#ta", "recieve teh package");
    await runMode(page, "improve");
    await page.locator(`${PANEL} [data-action="replace"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    const out1 = mockRewrite("recieve teh package", "improve");
    expect(await value(page, "#ta")).toBe(TA_TEXT.replace("recieve teh package", out1));
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("ta");
    await page.keyboard.press("ControlOrMeta+z");
    expect(await value(page, "#ta")).toBe(TA_TEXT);

    // input
    await openPanel(page, "#inp", "teh update");
    await runMode(page, "formal");
    await page.locator(`${PANEL} [data-action="replace"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await value(page, "#inp")).toBe(INP.replace("teh update", mockRewrite("teh update", "formal")));
    await page.keyboard.press("ControlOrMeta+z");
    expect(await value(page, "#inp")).toBe(INP);

    // contenteditable
    const before = await blocks(page, "#ce");
    await openPanel(page, "#ce", "i think we should definately ship");
    await runMode(page, "confident");
    await page.locator(`${PANEL} [data-action="replace"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    const out3 = mockRewrite("i think we should definately ship", "confident");
    expect(await blocks(page, "#ce")).toEqual([`Hello team, ${out3} it.`, "Second line stays here."]);
    await page.keyboard.press("ControlOrMeta+z");
    expect(await blocks(page, "#ce")).toEqual(before);

    // Every applied rewrite is counted.
    await expect.poll(async () => (await requests(engine, "/stats/event")).filter((r) => r.body.type === "rewrite").length).toBe(3);
  });

  test("Replace keeps links, bold text and lists in a rich editor, and undo brings back every word", async ({ page, fixture, engine }) => {
    test.skip(engine.real, "exact text depends on the mock");
    await page.goto(fixture("rewrite-fields.html"));
    const html = `<p>We recieve <a href="https://x.test/">teh new plan</a> and it is <b>very good</b> for us.</p><ul><li>Please recieve it soon.</li><li>Nothing to change here.</li></ul>`;
    await page.locator("#ce").evaluate((el, html) => {
      el.innerHTML = html;
      (el as HTMLElement).focus();
      getSelection()!.selectAllChildren(el);
    }, html);
    await page.locator(BTN).click();
    await runMode(page, "improve");
    await page.locator(`${PANEL} [data-action="replace"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    const now = () => page.locator("#ce").evaluate((el) => el.innerHTML.replaceAll("&nbsp;", " "));
    expect(await now()).toBe(html.replaceAll("recieve", "receive").replace("teh", "the").replace("very good", "excellent"));
    for (let i = 0; i < 4; i++) await page.keyboard.press("ControlOrMeta+z");
    expect(await now()).toBe(html);
  });

  test("Insert below / after adds the result without touching the selection", async ({ page, fixture, engine }) => {
    test.skip(engine.real, "exact text depends on the mock");
    await page.goto(fixture("rewrite-fields.html"));

    await openPanel(page, "#ta", "recieve teh package");
    await runMode(page, "improve");
    await expect(page.locator(`${PANEL} [data-action="insert"]`)).toHaveText("Insert below");
    await page.locator(`${PANEL} [data-action="insert"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await value(page, "#ta")).toBe(`${TA_TEXT}\n${mockRewrite("recieve teh package", "improve")}`);

    await openPanel(page, "#inp", "Thanks for teh update");
    await runMode(page, "friendly");
    await expect(page.locator(`${PANEL} [data-action="insert"]`)).toHaveText("Insert after");
    await page.locator(`${PANEL} [data-action="insert"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await value(page, "#inp")).toBe(`Thanks for teh update ${mockRewrite("Thanks for teh update", "friendly")} on the launch plan`);

    await openPanel(page, "#ce", "definately ship");
    await runMode(page, "improve");
    await page.locator(`${PANEL} [data-action="insert"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await blocks(page, "#ce")).toEqual(["Hello team, i think we should definately ship it.", mockRewrite("definately ship", "improve"), "Second line stays here."]);
    await expect.poll(async () => (await requests(engine, "/stats/event")).filter((r) => r.body.type === "rewrite").length).toBe(3);
  });

  test("Copy puts the result on the clipboard", async ({ page, fixture, context, engine }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(fixture("rewrite-fields.html"));
    await openPanel(page, "#ta", "recieve teh package");
    await runMode(page, "shorten");
    const out = await outText(page);
    if (engine.mock) expect(out).toBe(mockRewrite("recieve teh package", "shorten"));
    await page.locator(`${PANEL} [data-action="copy"]`).click();
    await expect(page.locator(`${PANEL} [data-action="copy"]`)).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(out.trim());
    expect(await value(page, "#ta")).toBe(TA_TEXT);
  });

  test("Replace finds the selection after the text moved, and reports it when the text is gone", async ({ page, fixture, engine }) => {
    test.skip(engine.real, "exact text depends on the mock");
    await page.goto(fixture("rewrite-fields.html"));
    await openPanel(page, "#ta", "teh package");
    await runMode(page, "improve");
    // Something else edits the field before the selection while the panel is open.
    await page.locator("#ta").evaluate((el: HTMLTextAreaElement) => { el.value = "NEW " + el.value; });
    await page.locator(`${PANEL} [data-action="replace"]`).click();
    await expect(page.locator(PANEL)).toHaveCount(0);
    expect(await value(page, "#ta")).toBe("NEW " + TA_TEXT.replace("teh package", mockRewrite("teh package", "improve")));

    await openPanel(page, "#ta", "Second sentence");
    await runMode(page, "improve");
    await page.locator("#ta").evaluate((el: HTMLTextAreaElement) => { el.value = "Everything was rewritten by someone else."; });
    await page.locator(`${PANEL} [data-action="replace"]`).click();
    await expect(page.locator(`${PANEL} .q-rw-error`)).toContainText("can't find it");
    expect(await value(page, "#ta")).toBe("Everything was rewritten by someone else.");
    await expect(page.locator(PANEL)).toBeVisible();
  });
});

test.describe("errors", () => {
  test("a stream error is shown inline with Retry", async ({ page, fixture, engine }) => {
    test.skip(engine.real, "the error trigger is a mock feature");
    await page.goto(fixture("rewrite-fields.html"));
    await page.locator("#ta").fill("This draft has __mock_error__ inside it.");
    await openPanel(page, "#ta", "This draft has __mock_error__");
    await page.locator(`${PANEL} [data-mode="improve"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "error");
    await expect(page.locator(`${PANEL} .q-rw-error`)).toContainText("Something went wrong");
    await expect(page.locator(`${PANEL} .q-rw-error`)).toContainText("Mock model failure");
    await expect(page.locator(`${PANEL} [data-action="replace"]`)).toHaveCount(0);
    await page.locator(`${PANEL} [data-action="retry"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "error");
    await expect.poll(async () => (await requests(engine, "/rewrite")).length).toBe(2);

    // An HTTP error from the engine is shown the same way.
    engine.mock!.state.failNext = { path: "/rewrite", status: 503, error: "All models are busy" };
    await page.locator(`${PANEL} [data-action="back"]`).click();
    await page.locator("#ta").fill("A perfectly normal sentence here.");
    await page.keyboard.press("Escape");
    await openPanel(page, "#ta", "perfectly normal sentence");
    await page.locator(`${PANEL} [data-mode="shorten"]`).click();
    await expect(page.locator(`${PANEL} .q-rw-error`)).toContainText("All models are busy");
    await page.locator(`${PANEL} [data-action="retry"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "done");
    expect(await outText(page)).toBe(mockRewrite("perfectly normal sentence", "shorten"));
  });

  test("offline engine: explains that it isn't running, Retry works once it is back", async ({ page, fixture, ext, engine }) => {
    await ext.setSettings({ engineUrl: "http://127.0.0.1:9" });
    await page.goto(fixture("rewrite-fields.html"));
    await openPanel(page, "#ta", "recieve teh package");
    await page.locator(`${PANEL} [data-mode="improve"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "error");
    await expect(page.locator(`${PANEL} .q-rw-error`)).toContainText("Quill engine isn't running");
    await expect(page.locator(`${PANEL} .q-rw-error`)).toContainText("popup");
    await ext.setSettings({ engineUrl: engine.url });
    await page.locator(`${PANEL} [data-action="retry"]`).click();
    await expect(page.locator(RESULT)).toHaveAttribute("data-status", "done");
    expect((await outText(page)).length).toBeGreaterThan(0);
  });
});
