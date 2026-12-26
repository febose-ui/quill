// Underlines stay on their words when the page restyles, moves or hides the field without telling anyone.
import type { Page } from "@playwright/test";
import { test, expect, QUILL } from "./harness";

const URL = "http://127.0.0.1:9777/x";
const TEXT = "Well I recieve many letters every day from all of my friends and teh postman is tired of it. We went home then.";
const RESTYLED: Record<string, string> = {
  "font size": `el.style.fontSize = "24px"`,
  "font size set by a class on the page": `document.body.classList.add("big")`,
  "font face": `el.style.fontFamily = "monospace"`,
  "letter spacing": `el.style.letterSpacing = "3px"`,
  "padding": `el.style.paddingLeft = "40px"`,
  "alignment": `el.style.textAlign = "center"`,
  "direction": `el.dir = "rtl"`,
  "scale": `wrap.style.transform = "scale(1.3)"`,
  "zoom on the container": `wrap.style.zoom = "1.25"`,
  "zoom on the page": `document.body.style.zoom = "1.25"`,
  "content inserted above": `document.body.prepend(Object.assign(document.createElement("div"), { style: "height:37px" }))`,
  "a transition": `wrap.style.transition = "transform .3s"; wrap.style.transform = "translateY(90px)"`,
};

const run = (page: Page, code: string) => page.evaluate(`{ const el = document.getElementById("f"), wrap = document.getElementById("wrap"); ${code} }`);

/** Left, bottom and width of each misspelling as the browser draws it, and of each visible underline. */
const positions = (page: Page) => page.evaluate(() => {
  const words = ["recieve", "teh"];
  const el = document.getElementById("f")!;
  let host: HTMLElement = el;
  let dx = 0, dy = 0;
  if (el instanceof HTMLTextAreaElement) {
    // A textarea's text has no rects of its own: lay the same text out in a div beside it.
    host = document.createElement("div");
    const cs = getComputedStyle(el);
    for (const k of ["font", "letterSpacing", "padding", "border", "textAlign", "direction", "lineHeight", "boxSizing", "width", "height"] as const) host.style[k] = cs[k];
    Object.assign(host.style, { whiteSpace: "pre-wrap", overflowWrap: "break-word", overflow: "auto", position: "absolute" });
    host.textContent = el.value;
    el.parentElement!.append(host);
    host.scrollTop = el.scrollTop;
    const a = host.getBoundingClientRect(), b = el.getBoundingClientRect();
    dx = b.x - a.x;
    dy = b.y - a.y;
  }
  const drawn: number[][] = [];
  const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    for (const w of words) {
      for (let i = n.data.indexOf(w); i >= 0; i = n.data.indexOf(w, i + 1)) {
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + w.length);
        const b = r.getBoundingClientRect();
        drawn.push([b.x + dx, b.bottom + dy, b.width]);
      }
    }
  }
  if (host !== el) host.remove();
  const underlines = [...document.querySelector("quill-root")!.shadowRoot!.querySelectorAll(".q-ul")]
    .filter((u) => u.checkVisibility()).map((u) => { const b = u.getBoundingClientRect(); return [b.x, b.bottom, b.width]; });
  return { drawn, underlines };
});

/** Furthest any underline is from its word, in pixels. */
async function drift(page: Page): Promise<number> {
  const { drawn, underlines } = await positions(page);
  if (drawn.length !== 2 || underlines.length !== 2) return Infinity;
  return Math.max(...drawn.flatMap((d, i) => d.map((v, j) => Math.abs(v - underlines[i]![j]!))));
}

/** Words inside the box and the page that have no underline on them, and how many underlines the page holds. */
async function scrolledView(page: Page) {
  const { drawn, underlines } = await positions(page);
  const view = await page.evaluate(() => {
    const a = document.getElementById("f")!.getBoundingClientRect(), b = document.getElementById("wrap")!.getBoundingClientRect();
    return { top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) };
  });
  const inView = drawn.filter(([, bottom]) => bottom! > view.top + 4 && bottom! < view.bottom - 4);
  const bare = inView.filter((d) => !underlines.some((u) => d.every((v, j) => Math.abs(v - u[j]!) < 2)));
  return { words: inView.length, bare: bare.length, held: underlines.length };
}

const REBUILT: Record<string, string> = {
  "moved to another parent": `const box = document.createElement("section"); wrap.prepend(box); box.append(el); el.focus()`,
  "replaced by a copy": `const copy = el.cloneNode(true); if ("value" in el) copy.value = el.value; el.replaceWith(copy); copy.focus()`,
  "taken out and put back": `const next = el.nextSibling; el.remove(); setTimeout(() => { wrap.insertBefore(el, next); el.focus(); }, 300)`,
  "given new text by a script": `if ("value" in el) el.value = "Hi you. " + el.value; else el.innerHTML = "<p>Hi you. " + el.textContent + "</p>"`,
  "stripped of Quill's own element": `document.querySelector("quill-root").remove()`,
};
const LOCKS = {
  textarea: [["el.readOnly = true", "el.readOnly = false"], ["el.disabled = true", "el.disabled = false; el.focus()"]],
  contenteditable: [[`el.contentEditable = "false"`, `el.contentEditable = "true"; el.focus()`]],
};

for (const kind of ["textarea", "contenteditable"] as const) {
  test.describe(kind, () => {
    test.beforeEach(async ({ page }) => {
      const field = kind === "textarea" ? `<textarea id="f"></textarea>` : `<div id="f" contenteditable></div>`;
      await page.route(URL, (r) => r.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>t</title><style>.big { font-size: 22px } .big #f { font-size: inherit }
          #wrap { height: 120px; overflow: auto; width: 420px; border: 1px solid } #f { width: 360px; height: 90px; font: 16px Arial; overflow: auto }</style>
          <div style="height:60px"></div><div id="wrap"><div style="height:20px"></div>${field}<div style="height:200px"></div></div>`,
      }));
    });
    const start = async (page: Page) => {
      await page.goto(URL);
      await page.click("#f");
      await page.keyboard.insertText(TEXT);
      await expect(page.locator(`${QUILL} .q-ul`)).toHaveCount(2);
      await expect.poll(() => drift(page)).toBeLessThan(2);
    };

    test("underlines follow restyled text", async ({ page }) => {
      test.setTimeout(90_000);
      for (const [name, code] of Object.entries(RESTYLED)) {
        await start(page);
        await run(page, code);
        await expect.poll(() => drift(page), { message: name, timeout: 4000 }).toBeLessThan(2);
      }
    });

    test("a long text is underlined wherever it is scrolled to, and only near there", async ({ page }) => {
      test.setTimeout(60_000);
      const boxes = {
        "scrolling inside the box": ["", "el"],
        "scrolling around a tall box": [`el.style.height = "9000px"`, "wrap"],
      };
      for (const [name, [setup, scroller]] of Object.entries(boxes)) {
        await page.goto(URL);
        await run(page, `${setup};
          const lines = Array.from({ length: 300 }, (_, i) => "Line " + i + " says I recieve " + "many ".repeat(i % 7) + "letters and teh postman is tired.");
          if ("value" in el) el.value = lines.join("\\n"); else el.innerHTML = lines.map((l) => "<p>" + l + "</p>").join("")`);
        await page.click("#f");
        for (const to of [0, 3000, 8000, 1500, 0]) {
          await run(page, `${scroller}.scrollTop = ${to}`);
          await expect.poll(async () => (await scrolledView(page)).bare, { message: `${name}, at ${to}`, timeout: 8000 }).toBe(0);
          const { words, held } = await scrolledView(page);
          expect(words, `${name}, at ${to}`).toBeGreaterThan(0);
          expect(held, `${name}, at ${to}`).toBeLessThan(200);
        }
        await page.keyboard.press("Control+Home");
        await page.keyboard.type("Well, ");
        await expect.poll(async () => (await scrolledView(page)).bare, { message: `${name}, typed`, timeout: 8000 }).toBe(0);
      }
    });

    test("underlines follow a field the page rebuilds", async ({ page }) => {
      for (const [name, code] of Object.entries(REBUILT)) {
        await start(page);
        await run(page, code);
        await expect.poll(() => drift(page).catch(() => Infinity), { message: name, timeout: 4000 }).toBeLessThan(2);
      }
    });

    test("a locked field is left alone until the page unlocks it", async ({ page }) => {
      for (const [lock, unlock] of LOCKS[kind]) {
        await start(page);
        const b = (await page.locator(`${QUILL} .q-ul`).first().boundingBox())!;
        await page.mouse.move(b.x + b.width / 2, b.y - 5, { steps: 3 });
        const card = page.locator(`${QUILL} .q-card.q-open`);
        await expect(card).toBeVisible();
        await run(page, lock!);
        await card.locator('[data-act="accept"]').click({ timeout: 900 }).catch(() => {});
        await expect(page.locator(`${QUILL} .q-ul`)).toHaveCount(0);
        expect(await page.evaluate(() => { const f = document.getElementById("f")!; return f instanceof HTMLTextAreaElement ? f.value : f.textContent; })).toBe(TEXT);
        await run(page, unlock!);
        await expect.poll(() => drift(page), { message: unlock }).toBeLessThan(2);
      }
    });

    test("underlines go when the field is hidden and return with it", async ({ page }) => {
      await start(page);
      for (const [hide, show] of [
        [`wrap.style.visibility = "hidden"`, `wrap.style.visibility = ""`],
        [`wrap.style.opacity = "0"`, `wrap.style.opacity = ""`],
        [`wrap.style.display = "none"`, `wrap.style.display = ""`],
      ]) {
        await run(page, hide!);
        await expect.poll(async () => (await positions(page)).underlines.length, { message: hide }).toBe(0);
        await run(page, show!);
        await expect.poll(() => drift(page), { message: show }).toBeLessThan(2);
      }
    });
  });
}
