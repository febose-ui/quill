// Helpers for driving Quill's field adapters (src/content/adapters) inside real
// editor fixture pages (test/fixtures/editors). The adapter bundle is injected
// into the page's MAIN world as window.__quillAdapters; one adapter for the
// fixture's editor lives at window.__qa.
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test as harnessTest, expect, FIXTURES } from "./harness";
import { ensureEditorsBuilt } from "../fixtures/build-editors.mjs";

export { expect, ensureEditorsBuilt };

export const LINES = [
  "Teh quick brown fox jumps over the lazy dog.",
  "Thier team will recieve alot of email every day, and some of it is wierd",
  "We definately need a better plan.",
];

export type EditorSpec = {
  /** Short id used in test titles. */
  name: string;
  /** Which real product uses this kind of editor. */
  like: string;
  page: string;
  /** Text the adapter must read from the managed field. */
  read: string;
  /** Text of the editor's own model (#state) for the whole page. */
  model: string;
  /** Whether inserting "\n" is meaningful (false for <input> and single-line blocks). */
  multiline: boolean;
};

const doc = LINES.join("\n");
export const EDITORS: EditorSpec[] = [
  { name: "react-textarea", like: "React controlled <textarea> (LinkedIn, Reddit comment box)", page: "editors/react-textarea.html", read: doc, model: doc, multiline: true },
  { name: "react-input", like: "React controlled <input>", page: "editors/react-input.html", read: LINES[1], model: LINES[1], multiline: false },
  { name: "prosemirror", like: "ProseMirror (ChatGPT, Notion-style editors)", page: "editors/prosemirror.html", read: doc, model: doc, multiline: true },
  { name: "lexical", like: "Lexical (Reddit, Facebook/Meta)", page: "editors/lexical.html", read: doc, model: doc, multiline: true },
  { name: "slate", like: "Slate (Discord)", page: "editors/slate.html", read: doc, model: doc, multiline: true },
  { name: "draft", like: "Draft.js (X / Twitter)", page: "editors/draft.html", read: doc, model: doc, multiline: true },
  { name: "plain-p", like: "Quill.js-style <p> per line (Slack, LinkedIn)", page: "editors/plain-p.html", read: doc, model: doc, multiline: true },
  {
    name: "gmail", like: "Gmail compose (div per line, <div><br></div>)", page: "editors/gmail.html",
    read: `Hi Sam,\n\n${LINES[0]}\n${LINES[1]}\n\n${LINES[2]}\n\nThanks,\nAna`,
    model: `Hi Sam,\n\n${LINES[0]}\n${LINES[1]}\n\n${LINES[2]}\n\nThanks,\nAna`, multiline: true,
  },
  { name: "notion", like: "Notion (one contenteditable per block)", page: "editors/notion.html", read: LINES[1], model: `Weekly notes\n${doc}`, multiline: false },
];

/** Adapter-level tests need no extension: a plain browser context is faster and isolates the adapters. */
export const adapterTest = harnessTest.extend<{}>({
  context: async ({ browser }, use) => {
    const c = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    await use(c);
    await c.close();
  },
  page: async ({ context }, use) => {
    const p = await context.newPage();
    await use(p);
  },
});

export const ADAPTERS_JS = join(FIXTURES, ".built/editors/adapters.js");

/** Wait until the fixture app has mounted. */
export async function waitReady(page: Page) {
  await page.waitForFunction(() => (window as any).__fixture?.ready === true, null, { timeout: 10_000 });
}

/** Open a fixture, inject the adapters bundle and create window.__qa for its editor. */
export async function openWithAdapter(page: Page, url: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await waitReady(page);
  await page.addScriptTag({ path: ADAPTERS_JS });
  await page.evaluate(() => {
    const w = window as any;
    const el = document.querySelector(w.__fixture.editor) as HTMLElement;
    const root = w.__quillAdapters.editableRoot(el);
    if (!root) throw new Error("editableRoot() returned null for " + w.__fixture.editor);
    const host = document.createElement("div");
    host.setAttribute("data-quill-ui", "test-mirror-host");
    document.body.appendChild(host);
    w.__qa = w.__quillAdapters.createAdapter(root, host);
  });
  return errors;
}

/** The editor's model text (#state), NBSP shown as a space like the adapter does. */
export async function modelText(page: Page): Promise<string> {
  return page.evaluate(() => (document.getElementById("state")!.textContent ?? "").replace(/ /g, " "));
}

export async function readText(page: Page): Promise<string> {
  return page.evaluate(() => (window as any).__qa.read() as string);
}

export async function selection(page: Page): Promise<{ start: number; end: number } | null> {
  return page.evaluate(() => { (window as any).__qa.read(); return (window as any).__qa.getSelection(); });
}

/** Offset of the nth occurrence of `find` in the adapter's current text. */
export async function offsetOfText(page: Page, find: string, nth = 0): Promise<number> {
  const t = await readText(page);
  let i = -1;
  for (let k = 0; k <= nth; k++) { i = t.indexOf(find, i + 1); if (i < 0) break; }
  if (i < 0) throw new Error(`"${find}" not found in ${JSON.stringify(t)}`);
  return i;
}

export type ReplaceResult = { ok: boolean; text: string; sel: { start: number; end: number } | null; strategy: string | null };

/** Run adapter.replaceRange for the nth occurrence of `find`. */
export async function replaceText(page: Page, find: string, replacement: string, nth = 0): Promise<ReplaceResult & { start: number }> {
  const start = await offsetOfText(page, find, nth);
  const r = await page.evaluate(async ([s, e, t]) => {
    const qa = (window as any).__qa;
    qa.read();
    const ok = await qa.replaceRange(s, e, t);
    // Let the editor's own async work (React re-render, Slate/Draft flush) settle.
    await new Promise((r) => setTimeout(r, 30));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    return { ok, text: qa.read(), sel: qa.getSelection(), strategy: qa.lastStrategy ?? null };
  }, [start, start + find.length, replacement] as const);
  return { ...r, start };
}

/**
 * Press the platform undo shortcut until both the DOM text and the model are back
 * to `original`, up to `max` presses. Returns the number of presses it took, or -1.
 */
export async function undoUntil(page: Page, original: string, originalModel: string, max = 4): Promise<number> {
  for (let n = 1; n <= max; n++) {
    await page.keyboard.press("ControlOrMeta+z");
    try {
      await expect.poll(async () => [await readText(page), await modelText(page)], { timeout: 1_000 }).toEqual([original, originalModel]);
      return n;
    } catch { /* not yet: press again */ }
  }
  return -1;
}

/** Viewport rects of the nth occurrence of `find` measured independently of the adapter. */
export async function independentRects(page: Page, find: string, nth = 0): Promise<{ left: number; top: number; width: number; height: number }[]> {
  return page.evaluate(([find, nth]) => {
    const w = window as any;
    const root: HTMLElement = w.__qa.el;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let seen = 0;
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      let i = -1;
      while ((i = n.data.indexOf(find, i + 1)) >= 0) {
        if (seen++ < nth) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + find.length);
        return Array.from(r.getClientRects()).filter((x) => x.width > 0.5).map((x) => ({ left: x.left, top: x.top, width: x.width, height: x.height }));
      }
    }
    throw new Error(`"${find}" not found in a single text node`);
  }, [find, nth] as const);
}

/** Adapter rects for [start,end). */
export async function adapterRects(page: Page, start: number, end: number) {
  return page.evaluate(([s, e]) => {
    const qa = (window as any).__qa;
    qa.read();
    return (qa.rangeRects(s, e) as DOMRect[]).map((x) => ({ left: x.left, top: x.top, width: x.width, height: x.height }));
  }, [start, end] as const);
}

/** For <textarea>/<input>: value offsets under the left and right edge of each rect (browser hit-testing). */
export async function caretOffsetsAt(page: Page, rects: { left: number; top: number; width: number; height: number }[]) {
  return page.evaluate((rects) => rects.map((r) => {
    const y = r.top + r.height / 2;
    const a = document.caretPositionFromPoint(r.left + 1.5, y);
    const b = document.caretPositionFromPoint(r.left + r.width - 1.5, y);
    return { start: a?.offset ?? -1, end: b?.offset ?? -1, node: a?.offsetNode?.nodeName ?? "" };
  }), rects);
}
