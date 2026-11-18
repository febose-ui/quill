// Auto-correct end to end: a curated typo fixes itself the moment the word
// completes, one Undo reverts it, the Options toggle switches it off, and
// real names are never touched. Runs against both mock and real engines
// (the fixes are local and deterministic).
import { test, expect } from "./harness";

test("fixes unambiguous typos as they are typed, with one-step undo of the last fix", async ({ page, ext, fixture }) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture("basic.html"));
  await page.locator("#ta").click();
  // End on a fix so the fix is the last undo transaction.
  await page.locator("#ta").pressSequentially("I recieve teh package teh ");
  await expect(page.locator("#ta")).toHaveValue("I receive the package the ");

  // One Undo reverts exactly that last fix ("the" back to "teh").
  await page.locator("#ta").press("Meta+z");
  await expect(page.locator("#ta")).toHaveValue("I receive the package teh ");
});

test("preserves capitalization, never touches names or all-caps", async ({ page, ext, fixture }) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture("basic.html"));
  await page.locator("#ta").click();
  await page.locator("#ta").pressSequentially("Teh team won ");
  await expect(page.locator("#ta")).toHaveValue("The team won ");
  await page.locator("#ta").pressSequentially("and I support Benfica ");
  await expect(page.locator("#ta")).toHaveValue("The team won and I support Benfica ");
  await page.locator("#ta").pressSequentially("playing with TEAM spirit ");
  await expect(page.locator("#ta")).toHaveValue("The team won and I support Benfica playing with TEAM spirit ");
});

test("the Options toggle switches auto-correct off", async ({ page, ext, fixture }) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture("basic.html"));
  await page.locator("#ta").click();
  await page.locator("#ta").pressSequentially("we beleive ");
  await expect(page.locator("#ta")).toHaveValue("we believe ");

  await ext.setSettings({ autoCorrect: false });
  await page.locator("#ta").pressSequentially("in teh plan ");
  await expect(page.locator("#ta")).toHaveValue("we believe in teh plan ");
});

test("the options page exposes the auto-correct switch", async ({ page, ext }) => {
  await page.goto(ext.url("options.html"));
  // e2e contexts start with auto-correct off (see the harness); the switch
  // reflects the stored setting and toggles it live.
  await expect(page.getByTestId("opt-autocorrect")).toHaveAttribute("aria-checked", "false");
  await page.getByTestId("opt-autocorrect").click();
  await expect(page.getByTestId("opt-autocorrect")).toHaveAttribute("aria-checked", "true");
  await expect.poll(async () => (await ext.getSettings()).autoCorrect).toBe(true);
  await page.getByTestId("opt-autocorrect").click();
  await expect(page.getByTestId("opt-autocorrect")).toHaveAttribute("aria-checked", "false");
  await expect.poll(async () => (await ext.getSettings()).autoCorrect).toBe(false);
});
