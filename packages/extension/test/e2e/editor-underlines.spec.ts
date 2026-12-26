// Underlines sit on their words while real editor libraries re-render under them, and drawing them never changes the text.
import type { Page } from "@playwright/test";
import { test, expect } from "./harness";
import { EDITORS, ensureEditorsBuilt, modelText, waitReady } from "./adapter-hooks";

test.beforeAll(() => ensureEditorsBuilt());

const WORDS = ["Teh", "teh", "Thier", "recieve", "wierd", "definately"];

/** Misspelled words in the focused editor with no underline on them, and underlines with no such word under them. */
const mismatches = (page: Page) => page.evaluate((words) => {
  const root = document.querySelector((window as any).__fixture.editor) as HTMLElement;
  const drawn: number[][] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    for (const m of n.data.matchAll(new RegExp(`\\b(?:${words.join("|")})\\b`, "g"))) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      const b = r.getBoundingClientRect();
      drawn.push([b.x, b.bottom, b.width]);
    }
  }
  const lines = [...(document.querySelector("quill-root")?.shadowRoot?.querySelectorAll<HTMLElement>(".q-ul") ?? [])]
    .filter((u) => u.checkVisibility() && words.includes(u.dataset.original!))
    .map((u) => { const b = u.getBoundingClientRect(); return [b.x, b.bottom, b.width]; });
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 2.5);
  return {
    words: drawn.length,
    bare: drawn.filter((d) => !lines.some((l) => near(d, l))).length,
    stray: lines.filter((l) => !drawn.some((d) => near(d, l))).length,
  };
}, WORDS);

const STEPS: [string, (page: Page) => Promise<void>][] = [
  ["typing at the start", async (p) => { await p.keyboard.press("ControlOrMeta+Home"); await p.keyboard.type("So teh plan and "); }],
  ["a new line above", async (p) => { await p.keyboard.press("ControlOrMeta+Home"); await p.keyboard.press("Enter"); }],
  ["joining the lines again", async (p) => { await p.keyboard.press("Delete"); await p.keyboard.press("ControlOrMeta+Home"); await p.keyboard.press("Delete"); }],
  ["undo", async (p) => { for (let i = 0; i < 3; i++) await p.keyboard.press("ControlOrMeta+z"); }],
  ["redo", async (p) => { for (let i = 0; i < 3; i++) await p.keyboard.press("ControlOrMeta+Shift+z"); }],
  ["cutting everything and pasting it back", async (p) => {
    await p.keyboard.press("ControlOrMeta+a");
    await p.keyboard.press("ControlOrMeta+x");
    await p.waitForTimeout(400);
    await p.keyboard.press("ControlOrMeta+v");
  }],
];

for (const ed of EDITORS.filter((e) => !e.name.startsWith("react-") && e.name !== "notion")) {
  test(`${ed.name}: underlines follow every edit and leave the text alone`, async ({ page, fixture, context }) => {
    test.setTimeout(60_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(fixture(ed.page));
    await waitReady(page);
    await page.locator(await page.evaluate(() => (window as any).__fixture.editor)).click();
    const settled = (step: string) => expect.poll(() => mismatches(page), { message: step, timeout: 6000 }).toMatchObject({ bare: 0, stray: 0 });
    await settled("opened");
    expect(await modelText(page)).toBe(ed.model);
    for (const [step, run] of STEPS) {
      await run(page);
      const before = await modelText(page);
      await page.waitForTimeout(300);
      await settled(step);
      expect((await mismatches(page)).words, step).toBeGreaterThan(3);
      await page.waitForTimeout(400);
      expect(await modelText(page), `${step}: Quill changed the text`).toBe(before);
    }
  });
}
