// Side panel e2e. The panel is opened as a normal extension page bound to the
// fixture tab with ?tabId= (chrome.sidePanel can't be opened without a user gesture).
//
// Specs tagged [inline] drive the real pipeline: typing into a page field ->
// inline content module -> DocState via the service-worker hub -> panel, and
// panel commands back into the page. They need src/content/inline to publish
// DocState and handle PanelCommands. The other specs only need the panel, the
// hub and the engine.
import type { Page } from "@playwright/test";
import { test, expect, type Ext } from "./harness";
import { panelPort } from "./panel-port";

async function openPanel(ext: Ext, page: Page): Promise<Page> {
  const tabId = await ext.tabIdOf(page);
  const panel = await page.context().newPage();
  await panel.setViewportSize({ width: 400, height: 860 });
  await panel.goto(ext.url(`sidepanel.html?tabId=${tabId}`));
  await expect(panel.locator(".sp-app")).toBeVisible();
  return panel;
}

const card = (panel: Page, original: string) => panel.locator(".sp-card", { has: panel.locator(".sp-card-preview .sp-from", { hasText: new RegExp(`^${original}$`) }) });

test.describe("side panel", () => {
  test("shows the empty state and the page host before any field is used", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await expect(panel.getByTestId("state-nofield")).toContainText("Click into any text box and start writing — Quill will check as you type.");
    await expect(panel.getByTestId("host")).toHaveText("127.0.0.1");
    await expect(panel.getByTestId("score")).toHaveAttribute("aria-label", "Overall score not available yet");
  });

  test("goals edited in the panel persist to chrome.storage", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await panel.getByRole("tab", { name: "Insights" }).click();
    const formality = panel.getByRole("radiogroup", { name: "Formality" });
    await expect(formality.getByRole("radio", { name: "Neutral" })).toHaveAttribute("aria-checked", "true");
    await formality.getByRole("radio", { name: "Formal", exact: true }).click();
    await panel.getByRole("radiogroup", { name: "Domain" }).getByRole("radio", { name: "Email" }).click();
    // Keyboard: arrow right inside the Intent radiogroup moves Inform -> Describe.
    await panel.getByRole("radiogroup", { name: "Intent" }).getByRole("radio", { name: "Inform" }).focus();
    await panel.keyboard.press("ArrowRight");
    await expect.poll(async () => (await ext.getSettings()).goals).toEqual({ audience: "general", formality: "formal", domain: "email", intent: "describe" });
    await expect(panel.locator('[data-goal="formality"] .sp-goal-help')).toContainText("Polished");

    await panel.reload();
    await panel.getByRole("tab", { name: "Insights" }).click();
    await expect(panel.getByRole("radiogroup", { name: "Formality" }).getByRole("radio", { name: "Formal", exact: true })).toHaveAttribute("aria-checked", "true");
    await expect(panel.getByRole("radiogroup", { name: "Domain" }).getByRole("radio", { name: "Email" })).toHaveAttribute("aria-checked", "true");
  });

  test("weekly stats render from the engine", async ({ page, ext, fixture, engine }) => {
    test.skip(engine.real, "exact numbers come from the mock engine");
    for (const category of ["correctness", "correctness", "clarity"]) {
      const r = await fetch(`${engine.url}/stats/event`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "accepted", category }) });
      expect(r.ok).toBe(true);
    }
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await panel.getByRole("tab", { name: "Insights" }).click();
    const weekly = panel.getByTestId("weekly");
    await expect(weekly.locator('[data-tile="accepted"] .sp-tile-value')).toHaveText("3");
    await expect(weekly.locator('[data-tile="words"] .sp-tile-label')).toHaveText("Words checked");
    await expect(weekly.locator('[data-tile="streak"] .sp-tile-label')).toHaveText("Day streak");
    await expect(weekly.locator('[data-category="correctness"] .sp-bar-value')).toHaveText("2");
    await expect(weekly.locator('[data-category="clarity"] .sp-bar-value')).toHaveText("1");
    await expect(weekly.locator('[data-category="correctness"] .sp-bar-fill')).toHaveAttribute("style", /width: 100%/);
    await expect(weekly.locator('[data-category="engagement"] .sp-bar-fill')).toHaveAttribute("style", /width: 0%/);
  });

  test("weekly stats render from any engine", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await panel.getByRole("tab", { name: "Insights" }).click();
    await expect(panel.getByTestId("weekly").locator('[data-tile="accepted"] .sp-tile-value')).toHaveText(/^\d[\d,]*$/);
    await expect(panel.getByTestId("weekly").locator(".sp-bar-row")).toHaveCount(4);
  });

  test("offline: explains how to start the engine; Retry re-checks; recovers once the engine is reachable", async ({ page, ext, fixture, engine }) => {
    await ext.setSettings({ engineUrl: "http://127.0.0.1:1" });
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    const card = panel.getByTestId("state-offline");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Quill engine isn’t running");
    await expect(card).toContainText("pnpm --filter engine start");
    await expect(card).toContainText("http://127.0.0.1:1");
    await expect(panel.getByTestId("score")).toHaveAttribute("aria-label", "Overall score not available yet");
    // Still offline: Retry asks the engine again and keeps the card.
    await panel.getByTestId("retry").click();
    await expect(card).toBeVisible();
    await expect(panel.getByTestId("retry")).toHaveText("Retry");
    // Pointing Quill at a running engine re-checks health by itself.
    await ext.setSettings({ engineUrl: engine.url });
    await expect(card).toBeHidden();
    await expect(panel.getByTestId("state-nofield")).toBeVisible();
  });

  test("site disabled: explains and turns Quill back on for the site", async ({ page, ext, fixture }) => {
    await ext.setSettings({ disabledSites: ["127.0.0.1", "example.org"] });
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await expect(panel.getByTestId("state-disabled")).toContainText("Quill is off for 127.0.0.1");
    await panel.getByTestId("enable-site").click();
    await expect.poll(async () => (await ext.getSettings()).disabledSites).toEqual(["example.org"]);
    await expect(panel.getByTestId("state-nofield")).toBeVisible();
    // The content script restarts on the settings change.
    const tabId = await ext.tabIdOf(page);
    await expect.poll(() => ext.sw.evaluate((id) => chrome.tabs.sendMessage(id, { type: "ping" }).catch((e) => String(e)), tabId)).toEqual({ ok: true, active: true });
  });

  test("follows the theme setting", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await ext.setSettings({ theme: "dark" });
    await expect(panel.locator("html")).toHaveAttribute("data-theme", "dark");
    const bg = await panel.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(23, 24, 28)");
    await ext.setSettings({ theme: "system" });
    await expect(panel.locator("html")).not.toHaveAttribute("data-theme", /.+/);
  });

  // ------------------------------------------------------------------ [inline]
  test("[inline] typed text shows grouped suggestions; Accept fixes the page", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter.");
    await panel.bringToFront();

    await expect(card(panel, "recieve")).toBeVisible({ timeout: 10_000 });
    await expect(card(panel, "teh")).toBeVisible();
    await expect(card(panel, "teh")).toHaveAttribute("data-category", "correctness");
    await expect(panel.getByRole("button", { name: /^Correctness: \d+$/ })).toBeVisible();
    await expect(panel.getByTestId("fix-all")).toContainText(/Fix all correctness \(\d+\)/);
    await expect(panel.getByTestId("host")).toHaveText("127.0.0.1");

    const teh = card(panel, "teh");
    await teh.locator(".sp-card-head").click();
    await expect(teh.locator(".sp-card-head")).toHaveAttribute("aria-expanded", "true");
    await expect(teh.locator(".sp-repl").first()).toHaveText("the");
    await expect(teh.getByRole("button", { name: "Add to dictionary" })).toBeVisible();
    await teh.getByRole("button", { name: "Accept" }).click();
    await expect(page.locator("#ta")).toHaveValue("I recieve the letter.");
    await expect(card(panel, "teh")).toHaveCount(0);
    await expect(card(panel, "recieve")).toBeVisible();
  });

  test("[inline] keyboard: Enter expands, D dismisses, A accepts", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter.");
    await panel.bringToFront();
    await expect(card(panel, "teh")).toBeVisible({ timeout: 10_000 });

    const first = panel.locator(".sp-card-head").first();
    await first.focus();
    await expect(first).toBeFocused();
    await panel.keyboard.press("Enter");
    await expect(first).toHaveAttribute("aria-expanded", "true");
    await panel.keyboard.press("Escape");
    await expect(first).toHaveAttribute("aria-expanded", "false");
    // Cards are ordered by position: recieve, then teh.
    await expect(panel.locator(":focus")).toHaveText(/recieve/);
    await panel.keyboard.press("ArrowDown");
    await expect(panel.locator(":focus")).toHaveText(/teh/);
    await panel.keyboard.press("d");
    await expect(card(panel, "teh")).toHaveCount(0);
    await expect(page.locator("#ta")).toHaveValue("I recieve teh letter.");
    await expect(panel.locator(":focus")).toHaveText(/recieve/);
    await panel.keyboard.press("a");
    await expect(page.locator("#ta")).toHaveValue("I receive teh letter.");
  });

  test("[inline] Fix all correctness applies every fix with one click", async ({ page, ext, fixture, engine }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter.");
    await panel.bringToFront();
    await expect(panel.getByTestId("fix-all")).toBeVisible({ timeout: 10_000 });
    await panel.getByTestId("fix-all").click();
    await expect(panel.locator(".sp-hint")).toHaveText("Press Ctrl/Cmd+Z in the text box to undo");
    await expect(page.locator("#ta")).toHaveValue("I receive the letter.");
    // A real engine may still have style notes on the corrected text; correctness must be clear.
    if (engine.real) await expect(panel.locator('.sp-card[data-category="correctness"]')).toHaveCount(0, { timeout: 20_000 });
    else await expect(panel.getByTestId("state-clean")).toContainText("Looking sharp — no issues found.", { timeout: 10_000 });
    await expect(panel.getByTestId("score")).toHaveAttribute("aria-label", /Overall score \d+ out of 100/);
  });

  test("[inline] Learn more, text stats and tone come from the checked text", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter. It was very good.");
    await panel.bringToFront();
    const c = card(panel, "teh");
    await expect(c).toBeVisible({ timeout: 10_000 });
    await c.locator(".sp-card-head").click();
    await c.getByRole("button", { name: "Learn more" }).click();
    // The why/example rows are classed <p>s; the explanation itself is the classless one.
    await expect(c.locator(".sp-explain p:not([class])")).toHaveText(/\S/);

    await panel.getByRole("tab", { name: "Insights" }).click();
    await expect(panel.locator('[data-stat="words"] dd')).toHaveText("8");
    await expect(panel.locator('[data-stat="sentences"] dd')).toHaveText("2");
    await expect(panel.locator('[data-stat="chars"] dd')).toHaveText("39");
    await expect(panel.locator('[data-stat="reading"] dd')).toHaveText("< 1 min");
    await expect(panel.getByTestId("readability")).toContainText(/\d+\/100/, { timeout: 10_000 });
    await expect(panel.locator(".sp-tone").first()).toBeVisible();
  });

  test("[inline] performance dials arrive with the full check", async ({ page, ext, fixture, engine }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    await page.locator("#ta").pressSequentially("I recieve teh letter. It was very good.");
    await panel.bringToFront();
    await expect(panel.getByTestId("category-scores")).toBeVisible({ timeout: 15_000 });
    const cells = panel.getByTestId("category-scores").locator(".sp-perf-cell");
    await expect(cells).toHaveCount(4);
    // Correctness and engagement were flagged; both dials sit below the clean 99.
    if (!engine.real) {
      await expect(cells.filter({ hasText: "Correctness" }).locator(".sp-perf-value")).toHaveText(/\b([3-9]\d)\b/);
      await expect(cells.filter({ hasText: "Engagement" }).locator(".sp-perf-value")).not.toHaveText("99");
      await expect(cells.filter({ hasText: "Clarity" }).locator(".sp-perf-value")).toHaveText("99");
      await expect(cells.filter({ hasText: "Delivery" }).locator(".sp-perf-value")).toHaveText("99");
    }
    for (const name of ["Correctness", "Clarity", "Engagement", "Delivery"]) {
      await expect(cells.filter({ hasText: name }).locator(".sp-meter")).toHaveAttribute("aria-label", `${name} score`);
    }
  });

  test("[inline] AI writing check shows the engine's heuristic signal", async ({ page, ext, fixture }) => {
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    // Past the engine's 30-word floor, with no formulaic markers in human text.
    await page.locator("#ta").pressSequentially("I wrote this note myself to say that the meeting starts at three instead of two today, so please plan around the new time and let me know if that works for your schedule.");
    await panel.bringToFront();
    await panel.getByRole("tab", { name: "Insights" }).click();
    const ai = panel.getByTestId("ai-writing");
    await expect(ai).toBeVisible({ timeout: 15_000 });
    await expect(ai.locator(".sp-aiw-title")).toHaveText(/human|signals/i);
    await expect(ai.locator(".sp-aiw-disclaimer")).toContainText("not proof of AI authorship");
  });

  test("[inline] AI card: suspect sentences, deep scan fusion, humanize", async ({ page, ext, fixture, engine }) => {
    test.skip(engine.real, "exact verdicts and rewrite text come from the mock engine");
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    const monarch =
      "In today's world, it is important to note that furthermore the migration of monarch butterflies spans thousands of miles across North America every single year without fail, and moreover this journey remains remarkable for scientists and observers alike who track it annually.";
    await page.locator("#ta").pressSequentially(monarch);
    await panel.bringToFront();
    await panel.getByRole("tab", { name: "Insights" }).click();
    const ai = panel.getByTestId("ai-writing");
    await expect(ai.locator(".sp-aiw-title")).toHaveText("Likely AI-written", { timeout: 15_000 });
    await expect(ai.locator(".sp-aiw-pct")).toContainText("87% AI");
    await expect(ai.locator(".sp-meter-lg")).toHaveAttribute("aria-valuenow", "87");

    // The signed evidence behind the reading.
    await ai.locator(".sp-aiw-toggle").click();
    await expect(ai.locator(".sp-aiw-evidence li")).toHaveCount(4);

    // The most suspect sentence, quoted with its reason.
    const suspects = ai.getByTestId("ai-suspects");
    await expect(suspects.locator("blockquote")).toHaveCount(1);
    await expect(suspects.locator("blockquote").first()).toContainText("In today's world");
    await expect(suspects.locator("blockquote .q-faint")).toHaveText("model-favourite vocabulary");

    // Deep scan fuses the deterministic local signal with the model judge.
    await ai.getByTestId("ai-deep-scan").click();
    await expect(ai.locator(".sp-aiw-split")).toContainText("local signal 87%");
    await expect(ai.locator(".sp-aiw-split")).toContainText("model judge 82%");
    await expect(ai.locator(".sp-aiw-summary")).toContainText("Deep scan says");
    await expect(ai.getByTestId("ai-deep-scan")).toHaveText("Deep scan again");

    // The fix-it companion opens the rewrite panel with a live humanize preview;
    // Replace applies it to the field through the real editing pipeline.
    await ai.getByTestId("ai-humanize").click();
    await page.bringToFront();
    const result = page.locator("quill-root .q-rw-panel .q-rw-result");
    await expect(result).toHaveAttribute("data-status", "done", { timeout: 15_000 });
    await page.locator('quill-root .q-rw-panel [data-action="replace"]').click();
    await expect
      .poll(async () => await page.locator("#ta").inputValue())
      .toContain("(And honestly, that's the gist of it.)");
    expect(await page.locator("#ta").inputValue()).not.toContain("furthermore");
  });

  test("originality scan indexes the text and reports matches", async ({ page, ext, fixture, engine }) => {
    test.skip(engine.real, "exact scan state comes from the mock engine");
    // Fresh index: nothing scanned yet.
    const reset = await fetch(`${engine.url}/__mock/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(reset.ok).toBe(true);

    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await page.bringToFront();
    await page.locator("#ta").click();
    const monarch = "The migration of monarch butterflies spans thousands of miles across North America every single year without fail.";
    await page.locator("#ta").pressSequentially(monarch);
    await panel.bringToFront();
    await panel.getByRole("tab", { name: "Insights" }).click();
    await panel.getByTestId("originality-scan").click();
    const result = panel.getByTestId("originality-result");
    await expect(result).toBeVisible({ timeout: 15_000 });
    await expect(result.locator(".sp-orig-clean")).toContainText("No shared passages");
    await expect(result).toContainText("added the text to your local originality index");

    // A second scan sharing a long verbatim passage flags the first document.
    await page.bringToFront();
    await page.locator("#ta").fill("");
    await page.locator("#ta").pressSequentially(`My cousin wrote that ${monarch} Which amazed me.`);
    await panel.bringToFront();
    await panel.getByTestId("originality-scan").click();
    await expect(result.locator(".sp-orig-flag")).toBeVisible({ timeout: 15_000 });
    const match = result.locator(".sp-orig-match").first();
    // The first scan was titled with the page title (the fixture's <title>).
    await expect(match.locator(".sp-orig-match-title")).toHaveText(/basic fields|untitled/i);
    await expect(match.locator(".sp-orig-match-pct")).toHaveText(/% of this text/);
    await match.locator(".sp-orig-match-head").click();
    await expect(match.locator(".sp-orig-passages blockquote").first()).toContainText("migration of monarch butterflies");
  });

  test("citations: cite this page, edit fields, copy an entry", async ({ page, ext, fixture, engine }) => {
    test.skip(engine.real, "exact citation strings come from the mock engine");
    await page.goto(fixture("basic.html"));
    const panel = await openPanel(ext, page);
    await panel.getByRole("tab", { name: "Insights" }).click();
    const cite = panel.getByTestId("citations");

    // One click: prefills the page and formats all three styles.
    await cite.getByTestId("cite-this-page").click();
    const results = cite.getByTestId("cite-results");
    await expect(results).toBeVisible({ timeout: 10_000 });
    await expect(results.locator(".sp-cite-row")).toHaveCount(4);
    await expect(results.locator('[data-style="apa"] .sp-cite-text')).toContainText("[APA]");
    await expect(results.locator('[data-style="harvard"] .sp-cite-style')).toHaveText("Harvard");

    // Copy buttons report back.
    await results.locator('[data-style="apa"] [data-copy="bibliography"]').click();
    await expect(results.locator('[data-style="apa"] [data-copy="bibliography"]')).toHaveText("Copied");

    // Editing fields and re-formatting keeps the entry in sync.
    await cite.getByLabel("Authors").fill("Jane Doe");
    await cite.getByTestId("cite-format").click();
    await expect(results.locator('[data-style="apa"] .sp-cite-text')).toContainText("Jane Doe", { timeout: 10_000 });

    // Journal tab offers the academic fields.
    await cite.getByRole("tab", { name: "Journal" }).click();
    await expect(cite.getByLabel("Journal")).toBeVisible();
    await expect(cite.getByLabel("Pages")).toBeVisible();
  });
});

test("the panel follows the page: address changes keep its state, a reload or a removed frame clears it", async ({ page, ext, fixture, context }) => {
  await page.goto(fixture("basic.html"));
  await page.click("#ta");
  await page.keyboard.insertText("I recieve letters.");
  const p = await panelPort(page, ext, context);
  const shown = async () => (await p.lastState())?.text ?? null;
  await expect.poll(shown).toBe("I recieve letters.");

  await page.evaluate(() => { history.pushState({}, "", "?step=2"); location.hash = "part"; });
  await page.waitForTimeout(500);
  await expect.poll(shown).toBe("I recieve letters.");

  await page.reload();
  await expect.poll(shown).toBeNull();

  await page.goto(fixture("inline-iframe.html"));
  await page.frameLocator("#frame").locator("#ta").click();
  await page.keyboard.insertText("I recieve parcels.");
  await expect.poll(shown).toBe("I recieve parcels.");
  await page.evaluate(() => document.getElementById("frame")!.remove());
  await expect.poll(shown).toBeNull();
});
