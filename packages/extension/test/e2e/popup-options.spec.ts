import { test, expect } from "./harness";
import type { Page } from "@playwright/test";

const status = (p: Page) => p.getByTestId("engine-status");

test.describe("popup", () => {
  test("shows the running engine with version and AI/rules pills", async ({ page, ext, engine }) => {
    await page.goto(ext.url("popup.html"));
    await expect(status(page)).toHaveAttribute("data-state", "ok");
    await expect(status(page)).toContainText("Engine running");
    if (!engine.real) {
      await expect(page.getByTestId("engine-version")).toHaveText("vmock-1.0.0");
      await expect(page.getByTestId("pill-ai")).toHaveText("AI on");
      await expect(page.getByTestId("pill-rules")).toHaveText("Rules on");
    } else {
      await expect(page.getByTestId("pill-ai")).toHaveText(/AI (on|off)/);
    }
    await expect(page.locator(".p-header h1")).toHaveText("Quill");
  });

  test("offline engine shows how to start it, Retry, and recovers when the URL is fixed", async ({ page, ext, engine }) => {
    await ext.setSettings({ engineUrl: "http://127.0.0.1:1" });
    await page.goto(ext.url("popup.html"));
    await expect(status(page)).toHaveAttribute("data-state", "down");
    await expect(status(page)).toContainText("Quill engine isn't running");
    const help = page.getByTestId("engine-help");
    await expect(help).toContainText("pnpm --filter engine start");
    await expect(help).toContainText("packages/engine/README.md");
    await expect(help.getByRole("button", { name: "Copy start command" })).toBeVisible();

    // Retry shows the checking state, then fails again.
    await page.getByTestId("engine-retry").click();
    await expect(status(page)).toHaveAttribute("data-state", "checking");
    await expect(status(page)).toHaveAttribute("data-state", "down");

    // Pointing the setting at a live engine re-checks on its own.
    await ext.setSettings({ engineUrl: engine.url });
    await expect(status(page)).toHaveAttribute("data-state", "ok");
  });

  test("copy button copies the start command", async ({ page, ext }) => {
    // Record what the page writes to the clipboard (reading it back needs a permission Chrome won't grant to extension origins).
    await page.addInitScript(() => {
      navigator.clipboard.writeText = async (t: string) => { (window as unknown as { __copied: string }).__copied = t; };
    });
    await ext.setSettings({ engineUrl: "http://127.0.0.1:1" });
    await page.goto(ext.url("popup.html"));
    const btn = page.getByRole("button", { name: "Copy start command" });
    await btn.click();
    await expect(page.locator(".q-cmd-copy.is-copied").first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __copied: string }).__copied)).toContain("pnpm --filter engine start");
  });

  test("site toggle writes settings.disabledSites for the target tab", async ({ page, ext, context, fixture }) => {
    await page.goto(fixture("basic.html"));
    const tabId = await ext.tabIdOf(page);
    const popup = await context.newPage();
    await popup.goto(ext.url(`popup.html?tabId=${tabId}`));
    const row = popup.getByTestId("site-row");
    await expect(row).toContainText("Check writing on 127.0.0.1");
    await expect(row).toHaveAttribute("data-state", "on");

    await popup.getByTestId("site-switch").click();
    await expect(row).toHaveAttribute("data-state", "off");
    await expect.poll(async () => (await ext.getSettings()).disabledSites).toEqual(["127.0.0.1"]);

    await popup.getByTestId("site-switch").click();
    await expect(row).toHaveAttribute("data-state", "on");
    await expect.poll(async () => (await ext.getSettings()).disabledSites).toEqual([]);

    // Changes made elsewhere (e.g. the options page) are reflected live.
    await ext.setSettings({ disabledSites: ["127.0.0.1"] });
    await expect(row).toHaveAttribute("data-state", "off");
  });

  test("browser and extension pages explain why the site toggle is unavailable", async ({ page, ext }) => {
    // Opened as a tab, the popup's own (extension) page is the active tab.
    await page.goto(ext.url("popup.html"));
    const row = page.getByTestId("site-row");
    await expect(row).toHaveAttribute("data-state", "unsupported");
    await expect(page.getByTestId("site-unsupported")).toContainText("extension pages");
    await expect(row.getByRole("switch")).toBeDisabled();
  });

  test("global switch and goal chips persist", async ({ page, ext }) => {
    await page.goto(ext.url("popup.html"));
    await page.getByTestId("enabled-switch").click();
    await expect.poll(async () => (await ext.getSettings()).enabled).toBe(false);
    await expect(page.getByTestId("enabled-switch")).toHaveAttribute("aria-checked", "false");

    await page.locator('[data-group="formality"] [data-value="formal"]').click();
    await page.locator('[data-group="domain"] [data-value="academic"]').click();
    await expect.poll(async () => (await ext.getSettings()).goals).toMatchObject({ formality: "formal", domain: "academic", audience: "general", intent: "inform" });

    await page.reload();
    await expect(page.locator('[data-group="formality"] [data-value="formal"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-group="domain"] [data-value="academic"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-group="domain"] [data-value="general"]')).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("enabled-switch")).toHaveAttribute("aria-checked", "false");
  });

  test("footer shows the sidebar shortcut from chrome.commands and links to settings", async ({ page, ext, context }) => {
    await page.goto(ext.url("popup.html"));
    const expected = await page.evaluate(async () => (await chrome.commands.getAll()).find((c) => c.name === "open-sidebar")?.shortcut ?? "");
    const hint = page.getByTestId("shortcut-hint");
    if (expected) await expect(hint.locator("kbd")).not.toHaveCount(0);
    else await expect(hint).toContainText("not set");

    const [opts] = await Promise.all([context.waitForEvent("page"), page.getByTestId("settings-link").click()]);
    await opts.waitForLoadState();
    expect(opts.url()).toBe(ext.url("options.html"));
  });

  test("Open sidebar opens the side panel for the tab's window and closes the popup", async ({ page, ext, context, fixture }) => {
    await page.goto(fixture("basic.html"));
    const tabId = await ext.tabIdOf(page);
    const popup = await context.newPage();
    await popup.goto(ext.url(`popup.html?tabId=${tabId}`));
    await expect(popup.getByTestId("site-row")).toHaveAttribute("data-state", "on");
    const closed = popup.waitForEvent("close");
    await popup.getByTestId("open-sidebar").click();
    await closed;
    await expect.poll(() => ext.sw.evaluate(async () =>
      (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.SIDE_PANEL] })).length)).toBeGreaterThan(0);
  });

  test("dark theme applies to the popup", async ({ page, ext }) => {
    await ext.setSettings({ theme: "dark" });
    await page.goto(ext.url("popup.html"));
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(23, 24, 28)");
  });
});

test.describe("options", () => {
  test("theme switch sets data-theme on <html> live and follows external changes", async ({ page, ext }) => {
    await page.goto(ext.url("options.html"));
    const html = page.locator("html");
    await page.locator('[data-group="theme"] [data-value="dark"]').click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect.poll(async () => (await ext.getSettings()).theme).toBe("dark");
    await expect(page.getByTestId("saved")).toHaveClass(/is-shown/);

    await page.locator('[data-group="theme"] [data-value="light"]').click();
    await expect(html).toHaveAttribute("data-theme", "light");

    await page.locator('[data-group="theme"] [data-value="system"]').click();
    await expect(html).not.toHaveAttribute("data-theme", /.+/);
    await expect.poll(async () => (await ext.getSettings()).theme).toBe("system");

    await ext.setSettings({ theme: "dark" });
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(page.locator('[data-group="theme"] [data-value="dark"]')).toHaveAttribute("aria-checked", "true");
  });

  test("language, AI quality, badge/rewrite switches and goals persist", async ({ page, ext }) => {
    await page.goto(ext.url("options.html"));
    await page.locator('[data-group="language"] [data-value="en-GB"]').click();
    await page.locator('[data-group="quality"] [data-value="think"]').click();
    await expect(page.locator('[data-group="quality"] [data-value="think"]')).toContainText("Deeper reasoning");
    await page.getByTestId("opt-badge").click();
    await page.getByTestId("opt-rewrite").click();
    await page.locator('#goals [data-group="audience"] [data-value="expert"]').click();
    await page.locator('#goals [data-group="intent"] [data-value="tell-story"]').click();
    await expect.poll(async () => {
      const s = await ext.getSettings();
      return [s.language, s.quality, s.showBadge, s.showRewrite, s.goals?.audience, s.goals?.intent];
    }).toEqual(["en-GB", "think", false, false, "expert", "tell-story"]);

    await page.reload();
    await expect(page.locator('[data-group="language"] [data-value="en-GB"]')).toHaveAttribute("aria-checked", "true");
    await expect(page.locator('[data-group="quality"] [data-value="think"]')).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("opt-badge")).toHaveAttribute("aria-checked", "false");
    await expect(page.locator('#goals [data-group="intent"] [data-value="tell-story"]')).toHaveAttribute("aria-pressed", "true");
  });

  test("dictionary: add, duplicate, search, remove with undo, import, export", async ({ page, ext }) => {
    await page.goto(ext.url("options.html"));
    const input = page.getByTestId("dict-input");
    const count = page.getByTestId("dict-count");
    await expect(count).toHaveText("0 words");

    await input.fill("Zanzibar");
    await input.press("Enter");
    await input.fill("quillify");
    await page.getByTestId("dict-add").click();
    await expect(count).toHaveText("2 words");
    await expect.poll(async () => (await ext.getSettings()).dictionary).toEqual(["quillify", "Zanzibar"]);

    await input.fill("zanzibar");
    await input.press("Enter");
    await expect(page.locator(".o-field-note.is-shown")).toContainText("already in your dictionary");
    await expect(count).toHaveText("2 words");

    await page.getByTestId("dict-search").fill("zan");
    await expect(page.locator(".o-word")).toHaveCount(1);
    await page.getByTestId("dict-search").fill("");
    await expect(page.locator(".o-word")).toHaveCount(2);

    await page.getByRole("button", { name: "Remove Zanzibar" }).click();
    await expect(count).toHaveText("1 word");
    await expect(page.getByTestId("toast")).toContainText("Removed “Zanzibar”");
    await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    await expect(count).toHaveText("2 words");
    await expect.poll(async () => (await ext.getSettings()).dictionary).toEqual(["quillify", "Zanzibar"]);

    await page.getByTestId("dict-file").setInputFiles({
      name: "words.txt", mimeType: "text/plain", buffer: Buffer.from("Kubernetes\r\n\r\nquillify\n  Brexit  \n# comment\nkubernetes\n"),
    });
    await expect(page.getByTestId("toast")).toContainText("Imported 2 new words");
    await expect(count).toHaveText("4 words");
    await expect.poll(async () => (await ext.getSettings()).dictionary).toEqual(["Brexit", "Kubernetes", "quillify", "Zanzibar"]);

    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("dict-export").click()]);
    expect(download.suggestedFilename()).toBe("quill-dictionary.txt");
    const stream = await download.createReadStream();
    let text = "";
    for await (const chunk of stream) text += chunk.toString();
    expect(text).toBe("Brexit\nKubernetes\nquillify\nZanzibar\n");

    // Words added elsewhere (e.g. from a suggestion card) appear live.
    await ext.setSettings({ dictionary: ["Brexit"] });
    await expect(count).toHaveText("1 word");
  });

  test("snippets: add with a shortcut, reject duplicates and bad shortcuts, remove with undo", async ({ page, ext }) => {
    await page.goto(ext.url("options.html"));
    const count = page.getByTestId("snip-count");
    await expect(count).toHaveText("0 snippets");

    await page.getByTestId("snip-name").fill("Email signoff");
    await page.getByTestId("snip-shortcut").fill(";signoff");
    await page.getByTestId("snip-text").fill("Best,\nAlex from Quill");
    await page.getByTestId("snip-add").click();
    await expect(count).toHaveText("1 snippet");
    await expect(page.getByTestId("snip-sc")).toHaveText(";signoff");
    await expect
      .poll(async () => (await ext.getSettings()).snippets)
      .toEqual([{ id: "snip-email-signoff", name: "Email signoff", text: "Best,\nAlex from Quill", shortcut: "signoff" }]);

    // Duplicate names and malformed shortcuts are refused with a note.
    await page.getByTestId("snip-name").fill("email signoff");
    await page.getByTestId("snip-text").fill("dup");
    await page.getByTestId("snip-add").click();
    await expect(page.locator(".o-field-note.is-shown")).toContainText("already exists");
    await page.getByTestId("snip-name").fill("Other");
    await page.getByTestId("snip-shortcut").fill("not valid!");
    await page.getByTestId("snip-add").click();
    await expect(page.locator(".o-field-note.is-shown")).toContainText("Shortcuts are letters");
    await expect(count).toHaveText("1 snippet");

    await page.getByRole("button", { name: "Remove Email signoff" }).click();
    await expect(count).toHaveText("0 snippets");
    await expect(page.getByTestId("toast")).toContainText("Removed “Email signoff”");
    await page.getByTestId("toast").getByRole("button", { name: "Undo" }).click();
    await expect(count).toHaveText("1 snippet");
    await expect.poll(async () => (await ext.getSettings()).snippets).toHaveLength(1);

    // Import a .txt: two new snippets (one with a shortcut, one without).
    const file = ";addr | Home address\n42 Example Street\n\nExampleton, EX 1\n\n; | Sign-off\nBest,\nAlex\n";
    await page.getByTestId("snip-file").setInputFiles({ name: "snippets.txt", mimeType: "text/plain", buffer: Buffer.from(file) });
    await expect(page.getByTestId("toast")).toContainText("Imported 2 new snippets");
    await expect(count).toHaveText("3 snippets");
    await expect
      .poll(async () =>
        (await ext.getSettings()).snippets?.map((s: { name: string; text: string; shortcut?: string }) =>
          ({ name: s.name, text: s.text, shortcut: s.shortcut })),
      )
      .toEqual([
        { name: "Email signoff", text: "Best,\nAlex from Quill", shortcut: "signoff" },
        { name: "Home address", text: "42 Example Street\n\nExampleton, EX 1", shortcut: "addr" },
        { name: "Sign-off", text: "Best,\nAlex" },
      ]);

    // Re-importing the same file adds nothing.
    await page.getByTestId("snip-file").setInputFiles({ name: "snippets.txt", mimeType: "text/plain", buffer: Buffer.from(file) });
    await expect(page.getByTestId("toast")).toContainText("Every snippet in that file already exists");
    await expect(count).toHaveText("3 snippets");

    // Export round-trips exactly the current snippets.
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("snip-export").click()]);
    expect(download.suggestedFilename()).toBe("quill-snippets.txt");
    const stream = await download.createReadStream();
    let exported = "";
    for await (const chunk of stream) exported += chunk.toString();
    expect(exported).toBe(
      ";signoff | Email signoff\nBest,\nAlex from Quill\n\n;addr | Home address\n42 Example Street\n\nExampleton, EX 1\n\n; | Sign-off\nBest,\nAlex\n",
    );
  });

  test("sites: add with validation, duplicate, remove", async ({ page, ext }) => {
    await page.goto(ext.url("options.html"));
    const input = page.getByTestId("site-input");
    const error = page.getByTestId("site-error");

    await input.fill("not a site");
    await input.press("Enter");
    await expect(error).toContainText("doesn't look like a site");
    await expect.poll(async () => (await ext.getSettings()).disabledSites ?? []).toEqual([]);

    await input.fill("https://WWW.Example.com/some/path?q=1");
    await page.getByTestId("site-add").click();
    await expect(page.locator('[data-host="www.example.com"]')).toBeVisible();
    await input.fill("mail.google.com");
    await input.press("Enter");
    await expect.poll(async () => (await ext.getSettings()).disabledSites).toEqual(["mail.google.com", "www.example.com"]);

    await input.fill("mail.google.com");
    await input.press("Enter");
    await expect(error).toContainText("already switched off");

    await page.getByRole("button", { name: "Turn Quill back on for www.example.com" }).click();
    await expect(page.locator('[data-host="www.example.com"]')).toHaveCount(0);
    await expect.poll(async () => (await ext.getSettings()).disabledSites).toEqual(["mail.google.com"]);
  });

  test("engine URL validation and test connection", async ({ page, ext, engine }) => {
    await page.goto(ext.url("options.html"));
    const url = page.getByTestId("engine-url");
    const result = page.getByTestId("engine-test-result");
    await expect(url).toHaveValue(engine.url);

    await page.getByTestId("engine-test").click();
    await expect(result).toHaveAttribute("data-state", "ok");
    await expect(result).toContainText("Connected");
    if (!engine.real) await expect(page.getByTestId("engine-test-version")).toHaveText("vmock-1.0.0");

    await url.fill("ftp://example.com");
    await url.press("Enter");
    await expect(page.getByTestId("engine-url-error")).toContainText("http:// or https://");
    await url.fill("not a url");
    await url.press("Enter");
    await expect(page.getByTestId("engine-url-error")).toContainText("isn't a valid URL");
    await expect.poll(async () => (await ext.getSettings()).engineUrl).toBe(engine.url);

    await url.fill("http://127.0.0.1:1/");
    await page.getByTestId("engine-test").click();
    await expect(result).toHaveAttribute("data-state", "fail");
    await expect(result).toContainText("Couldn't reach the engine at http://127.0.0.1:1");
    await expect.poll(async () => (await ext.getSettings()).engineUrl).toBe("http://127.0.0.1:1");
    await expect(page.locator("#engine").getByTestId("engine-help")).toContainText("pnpm --filter engine start");

    await page.getByTestId("engine-reset").click();
    await expect(url).toHaveValue("http://127.0.0.1:8730");
    await expect.poll(async () => (await ext.getSettings()).engineUrl).toBe("http://127.0.0.1:8730");

    await url.fill(engine.url);
    await url.press("Enter");
    await expect.poll(async () => (await ext.getSettings()).engineUrl).toBe(engine.url);
    await page.getByTestId("engine-test").click();
    await expect(result).toHaveAttribute("data-state", "ok");
  });

  test("keyboard shortcuts list and the browser shortcut page", async ({ page, ext, context }) => {
    await page.goto(ext.url("options.html"));
    await expect(page.locator('#shortcuts [data-command="open-sidebar"]')).toContainText("Open the Quill sidebar");
    await expect(page.locator("#shortcuts")).toContainText("brave://extensions/shortcuts");
    const [shortcuts] = await Promise.all([context.waitForEvent("page"), page.getByTestId("open-shortcuts").click()]);
    await expect.poll(() => shortcuts.url()).toBe("chrome://extensions/shortcuts");
  });

  test("about shows the manifest version; nav scrolls to sections", async ({ page, ext }) => {
    await page.goto(ext.url("options.html"));
    const version = await page.evaluate(() => chrome.runtime.getManifest().version);
    await expect(page.getByTestId("about-version")).toHaveText(`v${version}`);
    await page.locator(".o-nav-item", { hasText: "Engine" }).click();
    await expect(page.locator("#engine")).toBeInViewport();
    await expect(page.locator(".o-nav-item.is-active")).toHaveText("Engine");
  });
});
