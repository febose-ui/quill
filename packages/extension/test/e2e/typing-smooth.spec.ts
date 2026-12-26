// Typing performance with the extension active against the mock engine, in a
// <textarea> and a contenteditable of 2,000 and 10,000 words. Measured in the page:
//  - long tasks (PerformanceObserver "longtask"): the content script runs on the
//    page's main thread, so its long tasks show up here too;
//  - requestAnimationFrame gaps while typing (dropped frames);
//  - keystroke -> shifted underline written (MutationObserver on Quill's open
//    shadow root, first `.q-ul` style change after each keydown) and painted (next frame).
// Each run logs one line `QUILL_PERF {...}` for docs/extension/PERF.md.
import { test, expect, QUILL } from "./harness";

const TYPED = "and we will ship it soon ".repeat(8).slice(0, 200);

type Perf = {
  longTasks: number[];
  frameGaps: number[];
  underline: { write: number[]; paint: number[]; keys: number };
};

const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] * 10) / 10;
};

for (const [kind, size] of [["textarea", 2000], ["contenteditable", 2000], ["textarea", 10_000], ["contenteditable", 10_000]] as const) {
  test(`typing 200 chars mid-document in a ${size.toLocaleString("en-US")}-word ${kind} stays smooth`, async ({ page, fixture, engine }) => {
    test.setTimeout(90_000);
    await page.goto(`${fixture(kind === "textarea" ? "editors/perf-textarea.html" : "editors/perf-ce.html")}?words=${size}`);
    await page.waitForFunction(() => (window as any).__fixture?.ready === true);
    const words = await page.evaluate(() => (window as any).__perfParagraphs.join(" ").split(/\s+/).length);
    expect(words).toBe(size);

    // Caret just before the space that precedes a misspelling in the middle of the
    // document: every typed character then shifts that word's underline.
    await page.locator("#editor").click({ position: { x: 20, y: 20 } });
    await page.evaluate((kind) => {
      const ed = document.getElementById("editor") as HTMLElement;
      const paras: string[] = (window as any).__perfParagraphs;
      const pi = 10;
      const local = paras[pi].indexOf(" teh ") >= 0 ? paras[pi].indexOf(" teh ") : paras[pi].search(/ (recieve|definately|wierd|alot|thier|freind|occured) /);
      (window as any).__target = paras[pi].slice(local + 1).split(" ")[0];
      if (kind === "textarea") {
        const ta = ed as HTMLTextAreaElement;
        const off = paras.slice(0, pi).join("\n").length + 1 + local;
        ta.focus();
        ta.setSelectionRange(off, off);
      } else {
        const p = ed.querySelectorAll("p")[pi];
        p.scrollIntoView({ block: "center" });
        const r = document.createRange();
        r.setStart(p.firstChild!, local);
        r.collapse(true);
        ed.focus();
        getSelection()!.removeAllRanges();
        getSelection()!.addRange(r);
      }
    }, kind);
    // One throwaway edit scrolls the caret into view the way the browser does it.
    await page.keyboard.type("x");
    await page.keyboard.press("Backspace");

    // Wait for the extension to draw underlines (checks done) before measuring.
    const ulCount = () => page.evaluate((q) => document.querySelector(q)?.shadowRoot?.querySelectorAll(".q-ul").length ?? 0, QUILL);
    await expect.poll(ulCount, { timeout: 20_000 }).toBeGreaterThan(20);
    const target: string = await page.evaluate(() => (window as any).__target);
    await expect.poll(() => page.evaluate(([q, t]) => document.querySelector(q)?.shadowRoot?.querySelectorAll(`.q-ul[data-original="${t}"]`).length ?? 0, [QUILL, target] as const), { timeout: 10_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(800); // let the full /check settle

    await page.evaluate(() => {
      const w = window as any;
      const m = { longTasks: [] as { start: number; dur: number }[], frames: [] as number[], keys: [] as number[], writes: [] as number[], paints: [] as number[], loafs: [] as { start: number; dur: number; quillMs: number }[], running: true };
      w.__perf = m;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) m.longTasks.push({ start: e.startTime, dur: e.duration }); }).observe({ type: "longtask" });
      // Long animation frames carry script attribution: time spent in Quill's content script.
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as any[]) {
          const quillMs = (e.scripts ?? []).filter((s: any) => String(s.sourceURL ?? "").startsWith("chrome-extension://")).reduce((a: number, s: any) => a + s.duration, 0);
          m.loafs.push({ start: e.startTime, dur: e.duration, quillMs });
        }
      }).observe({ type: "long-animation-frame" });
      let last = performance.now();
      const loop = (t: number) => { if (!m.running) return; m.frames.push(t - last); last = t; requestAnimationFrame(loop); };
      requestAnimationFrame((t) => { last = t; requestAnimationFrame(loop); });
      document.addEventListener("keydown", () => m.keys.push(performance.now()), true);
      const sr = document.querySelector("quill-root")!.shadowRoot!;
      new MutationObserver((recs) => {
        const now = performance.now();
        if (recs.some((r) => (r.target as Element).classList?.contains("q-ul") || Array.from(r.addedNodes).some((n) => (n as Element).classList?.contains("q-ul")))) {
          const i = m.writes.push(now) - 1;
          // The frame that paints this write.
          requestAnimationFrame(() => { m.paints[i] = performance.now(); });
        }
      }).observe(sr, { subtree: true, attributes: true, attributeFilter: ["style"], childList: true });
    });

    // Self-check: the observer must see a deliberate 120 ms task, or "0 long tasks" means nothing.
    // (A page task, not page.evaluate: DevTools-driven evaluation is not reported as a long task.)
    await page.evaluate(() => { setTimeout(() => { const end = performance.now() + 120; while (performance.now() < end) { /* busy */ } }, 0); });
    await expect.poll(() => page.evaluate(() => (window as any).__perf.longTasks.some((t: { dur: number }) => t.dur >= 100))).toBe(true);
    await page.evaluate(() => { const m = (window as any).__perf; m.longTasks.length = 0; m.loafs.length = 0; m.frames.length = 0; });

    const t0 = Date.now();
    await page.keyboard.type(TYPED, { delay: 20 });
    const typingMs = Date.now() - t0;
    await page.waitForTimeout(300);

    const raw = await page.evaluate(() => {
      const m = (window as any).__perf;
      m.running = false;
      return { longTasks: m.longTasks, loafs: m.loafs, frames: m.frames, keys: m.keys, writes: m.writes, paints: m.paints };
    });
    const firstKey = raw.keys[0];
    const lastKey = raw.keys[raw.keys.length - 1];
    const perf: Perf = {
      longTasks: raw.longTasks.filter((t: { start: number }) => t.start >= firstKey && t.start <= lastKey + 100).map((t: { dur: number }) => t.dur),
      frameGaps: raw.frames,
      underline: { write: [], paint: [], keys: raw.keys.length },
    };
    // For each keystroke: the first underline write before the next keystroke, and its paint.
    for (let i = 0; i < raw.keys.length; i++) {
      const k = raw.keys[i];
      const next = raw.keys[i + 1] ?? Infinity;
      const wi = raw.writes.findIndex((x: number) => x >= k && x < next);
      if (wi < 0) continue;
      perf.underline.write.push(raw.writes[wi] - k);
      if (raw.paints[wi] !== undefined && raw.paints[wi] !== null) perf.underline.paint.push(raw.paints[wi] - k);
    }
    const summary = {
      field: kind,
      words,
      engine: engine.real ? "real" : "mock",
      typedChars: TYPED.length,
      typingMs,
      keydowns: perf.underline.keys,
      longTasks: { count: perf.longTasks.length, maxMs: perf.longTasks.length ? Math.round(Math.max(...perf.longTasks)) : 0 },
      longAnimationFrames: (() => {
        const l = (raw.loafs as { start: number; dur: number; quillMs: number }[]).filter((x) => x.start >= firstKey && x.start <= lastKey + 100);
        return { count: l.length, maxMs: l.length ? Math.round(Math.max(...l.map((x) => x.dur))) : 0, maxQuillScriptMs: l.length ? Math.round(Math.max(...l.map((x) => x.quillMs))) : 0 };
      })(),
      frameGapMs: { p50: pct(perf.frameGaps, 50), p95: pct(perf.frameGaps, 95), max: pct(perf.frameGaps, 100), frames: perf.frameGaps.length },
      keyToUnderlineWriteMs: perf.underline.write.length
        ? { p50: pct(perf.underline.write, 50), p95: pct(perf.underline.write, 95), max: pct(perf.underline.write, 100), samples: perf.underline.write.length }
        : null,
      keyToUnderlinePaintMs: perf.underline.paint.length
        ? { p50: pct(perf.underline.paint, 50), p95: pct(perf.underline.paint, 95), max: pct(perf.underline.paint, 100), samples: perf.underline.paint.length }
        : null,
    };
    console.log("QUILL_PERF " + JSON.stringify(summary));

    expect(perf.underline.keys, "every character produced a keydown").toBe(TYPED.length);
    expect(summary.longTasks.maxMs, "no long task > 100 ms while typing").toBeLessThanOrEqual(100);
    expect(summary.frameGapMs.p95!, "p95 frame gap < 50 ms").toBeLessThan(50);
    // The inline module moves underlines on every keystroke that shifts them.
    expect(summary.keyToUnderlineWriteMs, "underlines follow typing").not.toBeNull();
    expect(summary.keyToUnderlineWriteMs!.samples, "most keystrokes moved the underline after the caret").toBeGreaterThan(TYPED.length * 0.8);
    expect(summary.keyToUnderlineWriteMs!.p95!, "p95 keystroke -> underline written < 50 ms").toBeLessThan(50);

    // The field really got the text, and the misspelling after the caret is still underlined.
    if (kind === "textarea") expect(await page.locator("#editor").inputValue()).toContain(TYPED.trim());
    else expect(await page.locator("#editor").innerText()).toContain(TYPED.trim());
    expect(await ulCount()).toBeGreaterThan(20);
  });
}
