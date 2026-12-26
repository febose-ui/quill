// Google Docs sidebar mode against a fake Docs page served at the real
// docs.google.com URL (test/fixtures/gdocs.html): reading the text (accessibility
// layer, legacy HTML, export, selection), checking it, and applying fixes through
// Docs' own Find + paste. See docs/extension/GOOGLE_DOCS.md.
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect, QUILL } from "./harness";
import { panelPort } from "./panel-port";

const DOC_URL = "https://docs.google.com/document/d/TESTDOC/edit";

type FakeDocs = { text: string; selection: { start: number; end: number }; select(s: number, e: number): void; setText(t: string): void; exportText(): string };
const docText = (page: Page) => page.evaluate(() => (window as unknown as { __fakeDocs: FakeDocs }).__fakeDocs.text);

/**
 * Serve the fake editor at DOC_URL?query. The export endpoint answers with the
 * fake's current text (it "autosaves" instantly), or with `exportStatus`.
 */
async function openDoc(page: Page, context: BrowserContext, fakeSite: (g: string, f: string) => Promise<void>, query = "", exportStatus = 200) {
  await fakeSite("https://docs.google.com/**", "gdocs.html");
  // Registered after fakeSite, so it wins for the export URL.
  await context.route("https://docs.google.com/document/d/TESTDOC/export**", async (route) => {
    if (exportStatus !== 200) return route.fulfill({ status: exportStatus, contentType: "text/plain", body: "" });
    const text = await page.evaluate(() => (window as unknown as { __fakeDocs: FakeDocs }).__fakeDocs.exportText());
    return route.fulfill({ status: 200, contentType: "text/plain; charset=utf-8", body: text });
  });
  await page.goto(`${DOC_URL}${query ? `?${query}` : ""}`);
}

type Sug = { id: string; original: string; replacements: string[]; category: string; start: number };

test.describe("Google Docs sidebar mode", () => {
  test("reads the accessibility layer, publishes a gdocs DocState and shows the in-page badge", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite, "mode=annotated");
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => (await p.lastState())?.status ?? null, { timeout: engine.real ? 30_000 : 8_000 }).toBe("ok");
    const st = await p.lastState();
    expect(st).toMatchObject({ mode: "gdocs", source: expect.stringMatching(/accessibility/i), title: "Quill test doc" });
    expect(st.text).toContain("I will recieve the package tomorrow");
    const originals = st.suggestions.map((s: Sug) => s.original.toLowerCase());
    expect(originals).toContain("recieve");
    expect(originals).toContain("teh");
    // Docs paints on canvas: no inline underlines, a badge with the count instead.
    await expect(page.locator(`${QUILL} .q-ul`)).toHaveCount(0);
    await expect(page.locator(`${QUILL} .qg-badge`)).toBeVisible();
    await expect(page.locator(`${QUILL} .qg-badge`)).toContainText(String(st.suggestions.length));
  });

  test("applies a fix through Find + paste and picks the right one of several matches", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite, "mode=annotated");
    const p = await panelPort(page, ext, context);
    const tehs = async () => ((await p.lastState())?.suggestions ?? []).filter((s: Sug) => s.original === "teh" && s.replacements.length).sort((a: Sug, b: Sug) => a.start - b.start);
    await expect.poll(async () => (await tehs()).length, { timeout: engine.real ? 30_000 : 8000 }).toBe(2);
    // "teh" occurs twice; fix the second one only.
    const second = (await tehs())[1];
    const fix = second.replacements[0];
    const res = await p.command({ kind: "apply", suggestionId: second.id });
    expect(res).toMatchObject({ ok: true });
    await expect.poll(() => docText(page)).toContain(`Please send ${fix} report before Friday.`);
    expect(await docText(page)).toContain("and teh team will review it.");
    // The Find bar was closed again and the document re-read without that suggestion.
    expect(await page.evaluate(() => (window as unknown as { __fakeDocs: { findOpen: unknown } }).__fakeDocs.findOpen)).toBeNull();
    await expect.poll(async () => (await tehs()).length, { timeout: engine.real ? 30_000 : 8000 }).toBe(1);
  });

  test("falls back to Edit > Find and replace when the shortcut doesn't open Find", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite, "mode=annotated&find=menu");
    const p = await panelPort(page, ext, context);
    const recieve = async () => ((await p.lastState())?.suggestions ?? []).find((s: Sug) => s.original === "recieve" && s.replacements.length);
    await expect.poll(async () => !!(await recieve()), { timeout: engine.real ? 30_000 : 8000 }).toBe(true);
    const rec = (await recieve())!;
    expect(await p.command({ kind: "apply", suggestionId: rec.id })).toMatchObject({ ok: true });
    await expect.poll(() => docText(page)).toContain(`I will ${rec.replacements[0]} the package tomorrow`);
  });

  test("Fix all correctness, dismiss and add to dictionary", async ({ page, context, ext, fakeSite, engine }) => {
    test.skip(engine.real, "exact text depends on the mock");
    const text = "First line has teh typo.\nSecond line says recieve.\nThird line is wierd.";
    await openDoc(page, context, fakeSite, `mode=annotated&text=${encodeURIComponent(text)}`);
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => (await p.lastState())?.suggestions?.length ?? 0, { timeout: 8000 }).toBe(3);
    let st = await p.lastState();
    const wierd = st.suggestions.find((s: Sug) => s.original === "wierd");
    expect(await p.command({ kind: "dismiss", suggestionId: wierd.id })).toMatchObject({ ok: true });
    const rec = st.suggestions.find((s: Sug) => s.original === "recieve");
    expect(await p.command({ kind: "addToDictionary", word: "recieve", suggestionId: rec.id })).toMatchObject({ ok: true });
    await expect.poll(async () => (await ext.getSettings()).dictionary).toContain("recieve");
    await expect.poll(async () => (await p.lastState()).suggestions.map((s: Sug) => s.original)).toEqual(["teh"]);
    expect(await p.command({ kind: "fixAll", category: "correctness" })).toMatchObject({ ok: true, data: { applied: 1 } });
    await expect.poll(() => docText(page)).toBe("First line has the typo.\nSecond line says recieve.\nThird line is wierd.");
    // The dismissed one stays gone after the re-check of the changed text.
    await page.waitForTimeout(1500);
    st = await p.lastState();
    expect(st.suggestions.map((s: Sug) => s.original)).toEqual([]);
  });

  for (const mode of ["annotated", "legacy", "canvas"]) {
    test(`Undo all puts the document back after Fix all (${mode})`, async ({ page, context, ext, fakeSite, engine }) => {
      test.skip(engine.real, "exact text depends on the mock");
      const text = "First line has teh typo.\nSecond line says recieve and teh again.\nThird line is wierd, the end.";
      await openDoc(page, context, fakeSite, `${mode === "canvas" ? "" : `mode=${mode}&`}text=${encodeURIComponent(text)}`);
      const p = await panelPort(page, ext, context);
      await expect.poll(async () => (await p.lastState())?.suggestions?.length ?? 0, { timeout: 8000 }).toBe(4);
      const before = await docText(page);
      expect(await p.command({ kind: "fixAll", category: "correctness" })).toMatchObject({ ok: true, data: { applied: 4 } });
      expect(await docText(page)).toBe("First line has the typo.\nSecond line says receive and the again.\nThird line is weird, the end.");
      await expect.poll(async () => (await p.lastState()).undoBatch?.count).toBe(4);
      const { id } = (await p.lastState()).undoBatch;
      expect(await p.command({ kind: "undoFixAll", batchId: id })).toMatchObject({ ok: true, data: { undone: 4 } });
      expect(await docText(page)).toBe(before);
      await expect.poll(async () => (await p.lastState()).undoBatch).toBeFalsy();
      await expect.poll(async () => (await p.lastState()).suggestions.length, { timeout: 8000 }).toBe(4);
    });
  }

  test("Undo all refuses when the document changed since Fix all", async ({ page, context, ext, fakeSite, engine }) => {
    test.skip(engine.real, "exact text depends on the mock");
    await openDoc(page, context, fakeSite, `mode=annotated&text=${encodeURIComponent("This is teh first line.")}`);
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => (await p.lastState())?.suggestions?.length ?? 0, { timeout: 8000 }).toBe(1);
    await p.command({ kind: "fixAll", category: "correctness" });
    await expect.poll(async () => (await p.lastState()).undoBatch?.count).toBe(1);
    const { id } = (await p.lastState()).undoBatch;
    const edited = "This is the first line. And one more.";
    await page.evaluate((t) => (window as unknown as { __fakeDocs: FakeDocs }).__fakeDocs.setText(t), edited);
    const reply = await p.command({ kind: "undoFixAll", batchId: id });
    expect(reply).toMatchObject({ ok: false });
    expect(reply).toHaveProperty("error", expect.stringContaining("changed since Fix all"));
    expect(await docText(page)).toBe(edited);
  });

  test("reads the legacy HTML renderer", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite, "mode=legacy");
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => (await p.lastState())?.source ?? null, { timeout: engine.real ? 30_000 : 8_000 }).toMatch(/HTML layout/);
    await expect.poll(async () => (await p.lastState())?.text ?? "").toContain("Please send teh report before Friday.");
  });

  test("plain canvas: reads the document through its text export and applies fixes", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite);
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => (await p.lastState())?.source ?? null, { timeout: engine.real ? 30_000 : 8_000 }).toMatch(/export/i);
    await expect.poll(async () => ((await p.lastState())?.suggestions ?? []).map((s: Sug) => s.original.toLowerCase()), { timeout: engine.real ? 30_000 : 8_000 }).toContain("recieve");
    if (engine.real) return;
    const rec = (await p.lastState()).suggestions.find((s: Sug) => s.original === "recieve");
    expect(await p.command({ kind: "apply", suggestionId: rec.id })).toMatchObject({ ok: true });
    await expect.poll(() => docText(page)).toContain("I will receive the package");
  });

  test("export refused: explains it, then checks the selected text", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite, "", 403);
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => (await p.lastState())?.status ?? null, { timeout: 8000 }).toBe("error");
    expect((await p.lastState()).error ?? (await p.lastState()).source ?? "").toBeTruthy();
    const msg = JSON.stringify(await p.lastState());
    expect(msg).toMatch(/won't export|Select text/);
    // Select the last paragraph in the document: Docs mirrors it into the text-event iframe.
    const full = await docText(page);
    const start = full.indexOf("Please send teh report");
    await page.evaluate(([s, e]) => (window as unknown as { __fakeDocs: FakeDocs }).__fakeDocs.select(s, e), [start, full.length] as const);
    await expect.poll(async () => (await p.lastState())?.source ?? null, { timeout: 8000 }).toMatch(/Selected text/);
    await expect.poll(async () => ((await p.lastState())?.suggestions ?? []).map((s: Sug) => s.original.toLowerCase()), { timeout: engine.real ? 30_000 : 8_000 }).toContain("teh");
    if (engine.real) return;
    const teh = (await p.lastState()).suggestions.find((s: Sug) => s.original === "teh");
    expect(await p.command({ kind: "apply", suggestionId: teh.id })).toMatchObject({ ok: true });
    await expect.poll(() => docText(page)).toContain("Please send the report before Friday.");
    // The earlier "teh" outside the selection is untouched.
    expect(await docText(page)).toContain("and teh team will review it.");
  });

  test("a document that ignores edits: the fix is reported as not applied, nothing is changed", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite, "mode=annotated&readonly");
    const p = await panelPort(page, ext, context);
    const recieve = async () => ((await p.lastState())?.suggestions ?? []).find((s: Sug) => s.original === "recieve" && s.replacements.length);
    await expect.poll(async () => !!(await recieve()), { timeout: engine.real ? 30_000 : 8000 }).toBe(true);
    const before = await docText(page);
    const rec = (await recieve())!;
    const res = await p.command({ kind: "apply", suggestionId: rec.id }) as { ok: boolean; error?: string };
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Couldn't apply/);
    expect(await docText(page)).toBe(before);
    expect(JSON.stringify(await p.lastState())).toMatch(/Couldn't apply/);
  });

  test("typing in the document triggers a re-read and a fresh check (export strategy)", async ({ page, context, ext, fakeSite, engine }) => {
    await openDoc(page, context, fakeSite);
    const p = await panelPort(page, ext, context);
    const originals = async () => ((await p.lastState())?.suggestions ?? []).map((s: Sug) => s.original.toLowerCase());
    await expect.poll(originals, { timeout: engine.real ? 30_000 : 8_000 }).toContain("recieve");
    expect(await originals()).not.toContain("definately");
    await page.bringToFront();
    const len = (await docText(page)).length;
    await page.evaluate((n) => (window as unknown as { __fakeDocs: FakeDocs }).__fakeDocs.select(n, n), len);
    await page.keyboard.type(" We will definately go.");
    await expect.poll(() => docText(page)).toContain("We will definately go.");
    await expect.poll(async () => (await p.lastState())?.text ?? "", { timeout: engine.real ? 30_000 : 10_000 }).toContain("We will definately go.");
    await expect.poll(originals, { timeout: engine.real ? 30_000 : 10_000 }).toContain("definately");
    // An explicit recheck answers with the source it read from.
    expect(await p.command({ kind: "recheck" })).toMatchObject({ ok: true });
  });

  test("a panelCommand sent straight to the tab applies the fix", async ({ page, context, ext, fakeSite, engine }) => {
    test.skip(engine.real, "asserts the mock engine's exact suggestion");
    await openDoc(page, context, fakeSite, "mode=annotated");
    const p = await panelPort(page, ext, context);
    await expect.poll(async () => ((await p.lastState())?.suggestions ?? []).some((s: Sug) => s.original === "recieve"), { timeout: 8_000 }).toBe(true);
    const rec = (await p.lastState()).suggestions.find((s: Sug) => s.original === "recieve");
    // No frameId: it reaches every frame, including Docs' hidden text-event iframe, which must stay silent so the
    // top frame's answer is the one Chrome returns.
    const res = await ext.sw.evaluate(([tabId, id]) => chrome.tabs.sendMessage(tabId as number, { type: "panelCommand", command: { kind: "apply", suggestionId: id } }), [p.tabId, rec.id] as const);
    expect(res).toMatchObject({ ok: true });
    await expect.poll(() => docText(page)).toContain("I will receive the package");
  });
});
