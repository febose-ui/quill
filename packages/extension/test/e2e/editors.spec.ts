// Quill's field adapters against REAL editor libraries: React controlled fields,
// ProseMirror, Lexical, Slate, Draft.js, and the DOM-model editors used by Gmail,
// Slack/LinkedIn (<p> per line) and Notion (block per contenteditable).
//
// Part 1 drives the adapters directly in the page (MAIN world, no extension): read,
// selection, geometry, replaceRange + native undo, checked against the editor's
// own model in #state.
// Part 2 ("through the extension") drives the same fixes through the real content
// script via the side-panel command path; it needs the inline module.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test as extTest, PKG } from "./harness";
import {
  adapterTest as test, expect, EDITORS, LINES, ensureEditorsBuilt, openWithAdapter, modelText, readText, selection,
  offsetOfText, replaceText, undoUntil, independentRects, adapterRects, caretOffsetsAt, waitReady, type EditorSpec,
} from "./adapter-hooks";

test.beforeAll(async ({}, info) => {
  info.setTimeout(180_000);
  await ensureEditorsBuilt();
});

type Case = { id: string; find: string; repl: string; multiline?: boolean; needs?: string };
/** Every case targets text inside LINES[1] unless `needs` names another line. */
const CASES: Case[] = [
  { id: "mid-paragraph word", find: "recieve", repl: "receive" },
  { id: "word at paragraph start", find: "Thier", repl: "Their" },
  { id: "word at paragraph end", find: "wierd", repl: "weird" },
  { id: "multi-word span", find: "alot of email", repl: "a lot of mail" },
  { id: "deletion", find: "every day, ", repl: "" },
  { id: "first word of the document", find: "Teh", repl: "The", needs: LINES[0] },
  { id: "word in a later paragraph", find: "definately", repl: "definitely", needs: LINES[2] },
  { id: "multi-line insertion", find: "day, and", repl: "day.\nAnd", multiline: true },
];

const caseApplies = (ed: EditorSpec, c: Case) => (!c.multiline || ed.multiline) && (!c.needs || ed.read.includes(c.needs));

for (const ed of EDITORS) {
  test.describe(`${ed.name} — ${ed.like}`, () => {
    test("read() matches the editor model", async ({ page, fixture }) => {
      const errors = await openWithAdapter(page, fixture(ed.page));
      expect(await readText(page)).toBe(ed.read);
      expect(await modelText(page)).toBe(ed.model);
      expect(errors).toEqual([]);
    });

    test("selection offsets in both directions", async ({ page, fixture }) => {
      await openWithAdapter(page, fixture(ed.page));
      const start = await offsetOfText(page, "recieve");
      // DOM selection set independently of the adapter -> adapter offsets.
      await page.evaluate(([find]) => {
        const qa = (window as any).__qa;
        const el: HTMLElement = qa.el;
        el.focus();
        if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
          const i = el.value.indexOf(find);
          el.setSelectionRange(i, i + find.length);
          return;
        }
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
          const i = n.data.indexOf(find);
          if (i < 0) continue;
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + find.length);
          getSelection()!.removeAllRanges();
          getSelection()!.addRange(r);
          return;
        }
      }, ["recieve"] as const);
      expect(await selection(page)).toEqual({ start, end: start + 7 });
      // Adapter select() -> what the browser selected.
      const selected = await page.evaluate(([s, e]) => {
        const qa = (window as any).__qa;
        qa.select(s, e);
        const el = qa.el;
        if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return el.value.slice(el.selectionStart!, el.selectionEnd!);
        return getSelection()!.toString();
      }, [start + 10, start + 19] as const);
      expect(selected).toBe(ed.read.slice(start + 10, start + 19));
      // Collapsed caret at the very end.
      await page.evaluate(() => { const qa = (window as any).__qa; qa.read(); qa.select(qa.text.length, qa.text.length); });
      expect(await selection(page)).toEqual({ start: ed.read.length, end: ed.read.length });
    });

    test("rangeRects() line up with the words on screen", async ({ page, fixture }) => {
      await openWithAdapter(page, fixture(ed.page));
      for (const word of ["Thier", "recieve", "alot of email", "wierd"]) {
        const start = await offsetOfText(page, word);
        const got = await adapterRects(page, start, start + word.length);
        expect(got.length, word).toBeGreaterThan(0);
        const kind = await page.evaluate(() => (window as any).__qa.kind);
        if (kind === "contenteditable") {
          const want = await independentRects(page, word);
          expect(got.length, word).toBe(want.length);
          got.forEach((g, i) => {
            for (const k of ["left", "top", "width", "height"] as const) expect(Math.abs(g[k] - want[i][k]), `${word} ${k}`).toBeLessThanOrEqual(1);
          });
        } else {
          // No Range API inside a text control: let the browser hit-test the rects instead.
          const hits = await caretOffsetsAt(page, got);
          expect(hits[0].start, `${word} starts under its rect`).toBe(start);
          expect(hits[hits.length - 1].end, `${word} ends under its rect`).toBe(start + word.length);
        }
      }
    });

    for (const c of CASES) {
      const run = caseApplies(ed, c) ? test : test.skip;
      run(`replaceRange: ${c.id} updates DOM + model, caret, native undo`, async ({ page, fixture }) => {
        await openWithAdapter(page, fixture(ed.page));
        const before = await readText(page);
        const beforeModel = await modelText(page);
        const r = await replaceText(page, c.find, c.repl);
        test.info().annotations.push({ type: "strategy", description: String(r.strategy) });
        const want = before.slice(0, r.start) + c.repl + before.slice(r.start + c.find.length);
        expect(r.ok, "replaceRange resolved true").toBe(true);
        expect(r.text, "DOM text").toBe(want);
        await expect.poll(() => modelText(page), { message: "editor model" }).toBe(beforeModel.replace(before, want));
        const caret = r.start + c.repl.length;
        expect(r.sel, "caret right after the replacement").toEqual({ start: caret, end: caret });
        const presses = await undoUntil(page, before, beforeModel);
        test.info().annotations.push({ type: "undo-presses", description: String(presses) });
        expect(presses, "native undo restores the original in DOM and model").toBe(1);
      });
    }

    test("editor keeps working after a fix (typing continues at the caret)", async ({ page, fixture }) => {
      await openWithAdapter(page, fixture(ed.page));
      const before = await readText(page);
      const beforeModel = await modelText(page);
      const r = await replaceText(page, "recieve", "receive");
      expect(r.ok).toBe(true);
      await page.keyboard.type(" all");
      const want = before.replace("recieve", "receive all");
      await expect.poll(() => readText(page)).toBe(want);
      await expect.poll(() => modelText(page)).toBe(beforeModel.replace(before, want));
    });

    test("several fixes in a row (fix-all order) all land in the model", async ({ page, fixture }) => {
      await openWithAdapter(page, fixture(ed.page));
      const before = await readText(page);
      const beforeModel = await modelText(page);
      const fixes: [string, string][] = [["wierd", "weird"], ["alot", "a lot"], ["recieve", "receive"], ["Thier", "Their"]];
      if (before.includes(LINES[0])) fixes.push(["Teh", "The"]);
      let want = before;
      for (const [a, b] of fixes) {
        const r = await replaceText(page, a, b);
        expect(r.ok, a).toBe(true);
        want = want.replace(a, b);
        expect(r.text, a).toBe(want);
      }
      await expect.poll(() => modelText(page)).toBe(beforeModel.replace(before, want));
    });
  });
}

// ------------------------------------------------------------------ editor-specific details

test.describe("editor-specific details", () => {
  test("gmail: caret on an empty line maps to that line and back", async ({ page, fixture }) => {
    await openWithAdapter(page, fixture("editors/gmail.html"));
    const text = await readText(page);
    const emptyLine = text.indexOf("\n\n") + 1; // start of the first empty line
    const got = await page.evaluate(() => {
      const qa = (window as any).__qa;
      const div = qa.el.querySelector("div"); // <div><br></div>
      qa.el.focus();
      const r = document.createRange();
      r.setStart(div, 0);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
      return qa.getSelection();
    });
    expect(got).toEqual({ start: emptyLine, end: emptyLine });
    const back = await page.evaluate((o) => {
      const qa = (window as any).__qa;
      qa.select(o, o);
      const s = getSelection()!;
      return { node: s.anchorNode?.nodeName, parentIsFirstDiv: s.anchorNode === qa.el.querySelector("div") };
    }, emptyLine);
    expect(back).toEqual({ node: "DIV", parentIsFirstDiv: true });
  });

  test("gmail: typing on the empty line after a fix keeps offsets aligned", async ({ page, fixture }) => {
    await openWithAdapter(page, fixture("editors/gmail.html"));
    expect((await replaceText(page, "Thier", "Their")).ok).toBe(true);
    const r = await replaceText(page, "definately", "definitely");
    expect(r.ok).toBe(true);
    expect(await modelText(page)).toBe(r.text);
  });

  test("slack-style: text after a contenteditable=false mention can be fixed", async ({ page, fixture }) => {
    await openWithAdapter(page, fixture("editors/plain-p.html"));
    await page.evaluate(() => {
      const p = document.createElement("p");
      p.innerHTML = 'Ping <span class="mention" contenteditable="false" data-user="U1">@Sam Lee</span> about teh plan';
      (window as any).__qa.el.appendChild(p);
    });
    const text = await readText(page);
    expect(text.endsWith("\nPing @Sam Lee about teh plan")).toBe(true);
    const r = await replaceText(page, "teh", "the");
    expect(r.ok).toBe(true);
    expect(r.text.endsWith("\nPing @Sam Lee about the plan")).toBe(true);
    expect(await modelText(page)).toBe(r.text);
    expect(await page.locator(".mention").count()).toBe(1);
  });

  test("notion: a fix in one block leaves the other blocks untouched", async ({ page, fixture }) => {
    await openWithAdapter(page, fixture("editors/notion.html"));
    const r = await replaceText(page, "recieve", "receive");
    expect(r.ok).toBe(true);
    expect(await modelText(page)).toBe(`Weekly notes\n${LINES[0]}\n${LINES[1].replace("recieve", "receive")}\n${LINES[2]}`);
  });

  test("react: the fix survives React re-rendering from state", async ({ page, fixture }) => {
    for (const p of ["editors/react-textarea.html", "editors/react-input.html"]) {
      await openWithAdapter(page, fixture(p));
      const r = await replaceText(page, "recieve", "receive");
      expect(r.ok).toBe(true);
      // The fixture re-renders every 250 ms; an edit React never saw would be reverted.
      const renders = await page.locator("#editor").getAttribute("data-renders");
      await expect.poll(() => page.locator("#editor").getAttribute("data-renders")).not.toBe(renders);
      expect(await readText(page)).toBe(r.text);
      expect(await modelText(page)).toBe(r.text);
    }
  });
});

// ------------------------------------------------------------------ through the extension

// These drive the real content script (isolated world) via the side-panel command
// path: DocState is read from the service worker over a "quill-panel" port opened
// from an extension page, and fixes are applied with chrome.tabs.sendMessage
// {type:"panelCommand", command:{kind:"apply"}}. Field sessions and DocState come
// from the inline module; until it replaces its placeholder these are skipped.
const INLINE_SRC = join(PKG, "src/content/inline/index.ts");
const INLINE_LANDED = existsSync(INLINE_SRC) && !readFileSync(INLINE_SRC, "utf8").includes("PLACEHOLDER replaced by the inline module");

extTest.describe("through the extension (needs the inline module)", () => {
  extTest.skip(!INLINE_LANDED, "src/content/inline/index.ts is still the placeholder: no field sessions / DocState yet");
  extTest.beforeAll(async ({}, info) => {
    info.setTimeout(180_000);
    await ensureEditorsBuilt();
  });

  for (const ed of EDITORS) {
    extTest(`${ed.name}: Accept from the panel command path fixes DOM + model, undo restores`, async ({ page, context, ext, fixture, engine }) => {
      extTest.skip(engine.real, "suggestion texts are mock-engine specific");
      await page.goto(fixture(ed.page));
      await waitReady(page);
      const tabId = await ext.tabIdOf(page);
      const before = await page.evaluate(() => (document.getElementById("state")!.textContent ?? "").replace(/ /g, " "));
      // Focus the field the way a user does: click into it, at the end of "recieve".
      const sel = await page.evaluate(() => (window as any).__fixture.editor as string);
      await page.locator(sel).first().click();

      // Panel side: subscribe to this tab's DocState from an extension page.
      const panel = await context.newPage();
      await panel.goto(ext.url("popup.html"));
      await panel.evaluate((tabId) => {
        const w = window as any;
        w.__states = [];
        w.__port = chrome.runtime.connect({ name: "quill-panel" });
        w.__port.onMessage.addListener((m: any) => { if (m.type === "state") w.__states.push(m.state); });
        w.__port.postMessage({ type: "subscribe", tabId });
      }, tabId);
      const latest = () => panel.evaluate(() => { const s = (window as any).__states; return s[s.length - 1] ?? null; });
      await expect.poll(async () => ((await latest())?.suggestions ?? []).some((s: any) => s.original === "recieve"), { timeout: 15_000 }).toBe(true);
      const state = await latest();
      expect(ed.read).toBe(state.text);
      const sug = state.suggestions.find((s: any) => s.original === "recieve");
      expect(state.text.slice(sug.start, sug.end)).toBe("recieve");

      const res = await ext.sw.evaluate(([tabId, id]) => chrome.tabs.sendMessage(tabId as number, { type: "panelCommand", command: { kind: "apply", suggestionId: id } }), [tabId, sug.id] as const);
      expect(res).toMatchObject({ ok: true });
      const fixedModel = before.replace("recieve", "receive");
      await expect.poll(() => page.evaluate(() => (document.getElementById("state")!.textContent ?? "").replace(/ /g, " "))).toBe(fixedModel);
      // The fixed suggestion disappears from the published state.
      await expect.poll(async () => ((await latest())?.suggestions ?? []).some((s: any) => s.id === sug.id)).toBe(false);

      await page.bringToFront();
      await page.keyboard.press("ControlOrMeta+z");
      await expect.poll(() => page.evaluate(() => (document.getElementById("state")!.textContent ?? "").replace(/ /g, " "))).toBe(before);
      await panel.close();
    });
  }
});
