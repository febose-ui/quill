// What the user feels, measured in the browser with the unpacked extension.
// Opt-in: QUILL_PERF=1 [QUILL_ENGINE=real] npx playwright test perf --workers=1
// Results go to the console and test-results/perf-extension.json (see docs/extension/PERF.md).
import { mkdirSync, writeFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, expect, QUILL } from "./harness";
import { panelPort } from "./panel-port";

test.skip(!process.env.QUILL_PERF, "set QUILL_PERF=1 to measure");
test.describe.configure({ mode: "serial" });

const results: Record<string, { n: number; median: number; p90: number; max: number; samples: number[] }> = {};
function record(name: string, xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
  results[name] = { n: s.length, median: q(0.5), p90: q(0.9), max: s[s.length - 1]!, samples: xs.map((x) => Math.round(x)) };
  console.log(`[perf] ${name}: median ${q(0.5).toFixed(0)} ms, p90 ${q(0.9).toFixed(0)} ms (n=${s.length})`);
}
test.afterAll(() => {
  mkdirSync("test-results", { recursive: true });
  writeFileSync("test-results/perf-extension.json", JSON.stringify({ engine: process.env.QUILL_ENGINE ?? "mock", at: new Date().toISOString(), results }, null, 2));
});

/** Wall time in the page from `start` (performance.now() in the page) until `sel` exists inside Quill's shadow root. */
function waitInPage(page: Page, sel: string, timeout: number) {
  return page.evaluate(([sel, timeout]) => new Promise<number>((resolve, reject) => {
    const root = () => document.querySelector("quill-root")?.shadowRoot;
    const t0 = (window as unknown as { __t0: number }).__t0;
    const tick = () => {
      if (root()?.querySelector(sel as string)) return resolve(performance.now() - t0);
      if (performance.now() - t0 > (timeout as number)) return reject(new Error(`timeout waiting for ${sel}`));
      requestAnimationFrame(tick);
    };
    tick();
  }), [sel, timeout] as const);
}

test("keystroke -> underline: a typo is underlined after the word is typed", async ({ page, fixture }) => {
  test.setTimeout(180_000);
  await page.goto(fixture("basic.html"));
  const words = ["recieve", "definately", "wierd", "occured", "seperate", "untill", "beleive"];
  const xs: number[] = [];
  for (const [i, w] of words.entries()) {
    await page.locator("#ta").fill("");
    await page.locator("#ta").click();
    await page.keyboard.type(`Line ${i}: we will `, { delay: 20 });
    await page.waitForTimeout(1800); // let the checks of the clean prefix settle
    await page.keyboard.type(w, { delay: 20 });
    await page.evaluate(() => { (window as unknown as { __t0: number }).__t0 = performance.now(); });
    await page.keyboard.type(" it.", { delay: 20 });
    xs.push(await waitInPage(page, `.q-ul[data-original="${w}"]`, 15_000));
  }
  record("keystroke after a typo -> its underline is visible", xs);
});

test("pause -> score: the side panel gets score and tone after the full check", async ({ page, fixture, ext, context, engine }) => {
  test.setTimeout(180_000);
  await page.goto(fixture("basic.html"));
  const p = await panelPort(page, ext, context);
  const xs: number[] = [];
  for (let i = 0; i < 4; i++) {
    await page.bringToFront();
    await page.locator("#ta").fill("");
    await page.locator("#ta").click();
    const t0 = Date.now();
    await page.keyboard.insertText(`Run ${i}. I think we should of shipped the release earlier, but their was alot of work left in order to finish it.`);
    await expect.poll(async () => { const s = await p.lastState(); return s && s.score !== null && s.text?.startsWith(`Run ${i}.`) ? s.score : null; }, { timeout: engine.real ? 60_000 : 10_000, intervals: [50] }).not.toBeNull();
    xs.push(Date.now() - t0);
    await page.waitForTimeout(500);
  }
  record("stop typing -> score + tone in the side panel (incl. 1.5 s debounce)", xs);
});

test("rewrite: click Improve -> first words, -> complete", async ({ page, fixture }) => {
  test.setTimeout(240_000);
  await page.goto(fixture("rewrite-fields.html"));
  const firsts: number[] = [], totals: number[] = [];
  for (let i = 0; i < 4; i++) {
    await page.locator("#ta").evaluate((el: HTMLTextAreaElement, i) => {
      el.value = `I recieve teh package yesterday (${i}) and it was very good. Second sentence stays the same.`;
      el.focus();
      el.setSelectionRange(0, el.value.indexOf(". ") + 1);
    }, i);
    await expect(page.locator(`${QUILL} .q-rw-btn`)).toBeVisible();
    await page.locator(`${QUILL} .q-rw-btn`).click();
    await expect(page.locator(`${QUILL} .q-rw-panel [data-mode="improve"]`)).toBeVisible();
    const mode = page.locator(`${QUILL} .q-rw-panel [data-mode="improve"]`);
    await mode.evaluate((el) => {
      const w = window as unknown as { __t0: number; __first: number | null; __done: number | null };
      w.__first = w.__done = null;
      const root = document.querySelector("quill-root")!.shadowRoot!;
      const tick = () => {
        const out = root.querySelector(".q-rw-out")?.textContent ?? "";
        if (w.__first === null && out.trim()) w.__first = performance.now() - w.__t0;
        if (root.querySelector('.q-rw-result[data-status="done"]')) { w.__done = performance.now() - w.__t0; return; }
        requestAnimationFrame(tick);
      };
      el.addEventListener("click", () => { w.__t0 = performance.now(); requestAnimationFrame(tick); }, { once: true });
    });
    await mode.click();
    await expect(page.locator(`${QUILL} .q-rw-result`)).toHaveAttribute("data-status", "done", { timeout: 120_000 });
    const r = await page.evaluate(() => { const w = window as unknown as { __first: number; __done: number }; return { first: w.__first, done: w.__done }; });
    firsts.push(r.first); totals.push(r.done);
    await page.keyboard.press("Escape");
    await expect(page.locator(`${QUILL} .q-rw-panel`)).toHaveCount(0);
  }
  record("rewrite (quality fast): click -> first words on screen", firsts);
  record("rewrite (quality fast): click -> complete", totals);
});

test("typing latency in a 2,000-word document (keydown -> next paint)", async ({ page, fixture, ext }) => {
  test.setTimeout(180_000);
  const para = "We recieve teh reports every week and this is very good for the team. It helps us plan the next steps in order to ship on time. ";
  for (const enabled of [false, true]) {
    await ext.setSettings({ enabled });
    await page.goto(fixture("inline-long.html"));
    await page.evaluate((para) => {
      const ta = document.querySelector<HTMLTextAreaElement>("#long")!;
      ta.value = Array.from({ length: 80 }, () => para).join("");
      const ce = document.querySelector<HTMLElement>("#longce")!;
      for (let i = 0; i < 80; i++) { const p = document.createElement("p"); p.textContent = para; ce.appendChild(p); }
      const w = window as unknown as { __lat: number[] };
      w.__lat = [];
      document.addEventListener("keydown", () => { const t = performance.now(); requestAnimationFrame(() => setTimeout(() => w.__lat.push(performance.now() - t), 0)); }, true);
    }, para);
    for (const [sel, label] of [["#long", "textarea"], ["#longce", "contenteditable"]] as const) {
      await page.click(sel);
      // Middle of the document: everything after the caret moves on every keystroke.
      await page.$eval(sel, (el) => {
        if (el instanceof HTMLTextAreaElement) { const m = el.value.length >> 1; el.setSelectionRange(m, m); return; }
        const p = el.children[40]!.firstChild!;
        const r = document.createRange(); r.setStart(p, 20); r.collapse(true);
        const s = getSelection()!; s.removeAllRanges(); s.addRange(r);
      });
      await page.waitForTimeout(enabled ? 4000 : 500);
      if (enabled) await expect(page.locator(`${QUILL} .q-field[data-kind="${label}"] .q-ul`).first()).toBeVisible({ timeout: 30_000 });
      await page.evaluate(() => { (window as unknown as { __lat: number[] }).__lat = []; });
      await page.keyboard.type("and more words typed here ", { delay: 40 });
      await page.waitForTimeout(300);
      const lat = await page.evaluate(() => (window as unknown as { __lat: number[] }).__lat);
      record(`keydown -> paint, ${label}, 2,000 words, Quill ${enabled ? "on" : "off"}`, lat);
    }
  }
});
