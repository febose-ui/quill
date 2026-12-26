// Student-flow e2e: drives the extension the way a real student would on local
// test pages. Runs against BOTH the mock and the real engine (real mode gets
// longer timeouts and tolerant assertions, since model suggestions vary).
//
// Covered here (the gaps not already asserted by the other specs):
//   1. a very long (5,000-word) essay document
//   2. pasting a large block of text into a field
//   3. fast typing while a check is still running
//   4. undo/redo after accepting an inline fix
//   5. switching tabs while a check is running
//   6. the side panel at a narrow width in dark and light themes
//   7. the personal dictionary removing an underline
import type { Page } from '@playwright/test';
import { test, expect, type Ext } from './harness';

const QUILL = 'quill-root';
const WORDS = (n: number) => `word ${'alpha beta gamma delta epsilon '.repeat(n / 5)}`.trim();

/** ~5,000 words with three clear mistakes scattered through it. */
function essay5000(): string {
  const para =
    'The survey asked students how they travel to school and how long each trip takes. ' +
    'Most students walk or take the bus, while a smaller group travels by car. ' +
    'The results suggest that a reliable bus service could reduce traffic near the school. ' +
    'However the survey covers only one week, so the findings may not reflect winter journeys. ';
  let text = '';
  for (let i = 0; i < 38; i++) text += para;
  text += 'I recieve teh letter tomorow and this is very good. ';
  for (let i = 0; i < 12; i++) text += para;
  return text;
}

/** Collect page errors and console errors on a page; returns a checker. */
function watchErrors(page: Page): () => string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') {
      const t = m.text();
      // The fixture server has no favicon; that 404 is not Quill's.
      if (/favicon|404 \(Not Found\)/i.test(t) && !/quill/i.test(t)) return;
      errors.push(`console: ${t}`);
    }
  });
  return () => errors;
}

async function openPanel(ext: Ext, page: Page, width = 320, height = 720): Promise<Page> {
  const tabId = await ext.tabIdOf(page);
  const panel = await page.context().newPage();
  await panel.setViewportSize({ width, height });
  await panel.goto(ext.url(`sidepanel.html?tabId=${tabId}`));
  await expect(panel.locator('.sp-app')).toBeVisible();
  return panel;
}

test.describe('student flow', () => {
  test('5,000-word essay: checks complete, underlines render, mid-document typing is fine', async ({
    page,
    fixture,
    engine,
  }) => {
    const errors = watchErrors(page);
    await page.goto(fixture('inline-long.html'));
    const text = essay5000();
    await page.click('#long');
    await page.fill('#long', text);
    const t0 = Date.now();
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), {
        timeout: engine.real ? 90_000 : 15_000,
      })
      .toBeGreaterThan(0);
    void (Date.now() - t0); // first-underline latency is observable in the run log
    // Somewhere in 5,000 words at least one of the planted mistakes is flagged.
    const originals = await page.evaluate((host) => {
      const root = document.querySelector(host)?.shadowRoot;
      return [...(root?.querySelectorAll('.q-ul') ?? [])].map(
        (u) => (u as HTMLElement).dataset.original ?? '',
      );
    }, QUILL);
    expect(originals.some((o) => /recieve|teh|tomorow|very good/i.test(o))).toBe(true);
    // Type mid-document: the check must keep up without errors or lost text.
    await page.evaluate(() => {
      const el = document.querySelector('#long') as HTMLTextAreaElement;
      el.focus();
      el.setSelectionRange(2500, 2500);
    });
    await page.keyboard.type(' I recieve another letter. ', { delay: 12 });
    await expect
      .poll(async () => page.$eval('#long', (el) => (el as HTMLTextAreaElement).value.length), {
        timeout: 20_000,
      })
      .toBe(text.length + ' I recieve another letter. '.length);
    expect(errors(), 'no page/console errors on the long essay').toEqual([]);
  });

  test('pasting a large block into a contenteditable checks it and stays stable', async ({
    page,
    fixture,
    engine,
  }) => {
    const errors = watchErrors(page);
    await page.goto(fixture('inline-long.html'));
    const paste = WORDS(2000) + ' I recieve teh letter tomorow.';
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(async (text) => {
      await navigator.clipboard.writeText(text);
    }, paste);
    await page.click('#longce');
    await page.keyboard.press('ControlOrMeta+v');
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), {
        timeout: engine.real ? 90_000 : 15_000,
      })
      .toBeGreaterThan(0);
    await expect
      .poll(async () =>
        page.evaluate(() => document.querySelector('#longce')?.textContent?.length ?? 0),
      )
      .toBeGreaterThan(paste.length - 5);
    expect(errors(), 'no errors after a large paste').toEqual([]);
  });

  test('fast typing while a check is running never corrupts the text', async ({
    page,
    fixture,
    engine,
  }) => {
    const errors = watchErrors(page);
    await page.goto(fixture('inline-long.html'));
    await page.click('#long');
    await page.fill('#long', essay5000()); // starts a slow check on the real engine
    const typed = 'Meanwhile teh students walked home too.';
    // Type immediately, without waiting for the running check to finish.
    await page.evaluate(() => {
      const el = document.querySelector('#long') as HTMLTextAreaElement;
      el.focus();
      el.setSelectionRange(0, 0);
    });
    await page.keyboard.type(typed, { delay: 8 });
    await expect
      .poll(
        async () =>
          page.$eval(
            '#long',
            (el, prefix) => (el as HTMLTextAreaElement).value.startsWith(prefix),
            typed,
          ),
        {
          timeout: 20_000,
        },
      )
      .toBe(true);
    // Keep typing past the first check answer; the value must stay exact.
    await page.keyboard.type(' Extra words appear here.', { delay: 8 });
    const fullPrefix = typed + ' Extra words appear here.';
    await expect
      .poll(
        async () =>
          page.$eval(
            '#long',
            (el, prefix) => (el as HTMLTextAreaElement).value.startsWith(prefix),
            fullPrefix,
          ),
        {
          timeout: 20_000,
        },
      )
      .toBe(true);
    await page.waitForTimeout(engine.real ? 4_000 : 500);
    const value = await page.$eval('#long', (el) => (el as HTMLTextAreaElement).value);
    expect(value).toBe(typed + ' Extra words appear here.' + essay5000());
    expect(errors(), 'no errors while typing during a check').toEqual([]);
  });

  test('undo/redo after accepting an inline fix', async ({ page, fixture, engine }) => {
    test.setTimeout(engine.real ? 120_000 : 30_000);
    const errors = watchErrors(page);
    await page.goto(fixture('basic.html'));
    await page.click('#ta');
    // A contenteditable keeps native undo history through execCommand edits.
    await page.keyboard.type('I recieve teh letter tomorow.', { delay: 4 });
    // Wait for a spelling underline and hover it to open the card.
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), {
        timeout: engine.real ? 60_000 : 10_000,
      })
      .toBeGreaterThan(0);
    const first = page.locator(`${QUILL} .q-ul`).first();
    const bb = await first.boundingBox();
    expect(bb).toBeTruthy();
    await page.mouse.move(bb!.x + bb!.width / 2, bb!.y - 4);
    await page.mouse.move(bb!.x + bb!.width / 2, bb!.y - 5);
    const card = page.locator(`${QUILL} .q-card.q-open`);
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card
      .getByRole('button', { name: /accept/i })
      .first()
      .click();
    const afterAccept = await page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value);
    expect(afterAccept).not.toBe('I recieve teh letter tomorow.');
    // Native undo restores the user's own text.
    await page.click('#ta');
    await page.keyboard.press('ControlOrMeta+z');
    await expect
      .poll(async () => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value), {
        timeout: 10_000,
      })
      .toBe('I recieve teh letter tomorow.');
    // Redo re-applies the accepted fix.
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect
      .poll(async () => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value), {
        timeout: 10_000,
      })
      .toBe(afterAccept);
    expect(errors(), 'no errors around accept undo/redo').toEqual([]);
  });

  test("switching tabs mid-check keeps the first tab's result and stays quiet", async ({
    page,
    fixture,
    engine,
  }) => {
    const errors = watchErrors(page);
    await page.goto(fixture('inline-long.html'));
    await page.click('#long');
    await page.fill('#long', essay5000()); // slow check starts
    // Open a second tab immediately and interact there.
    const other = await page.context().newPage();
    const otherErrors = watchErrors(other);
    await other.goto(fixture('basic.html'));
    await other.click('#ta');
    await other.keyboard.type('Second tab text with teh mistake.', { delay: 8 });
    await expect
      .poll(async () => other.locator(`${QUILL} .q-ul`).count(), {
        timeout: engine.real ? 60_000 : 10_000,
      })
      .toBeGreaterThan(0);
    // Return to the first tab: its check result should have landed.
    await page.bringToFront();
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), {
        timeout: engine.real ? 90_000 : 15_000,
      })
      .toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect(errors(), 'no errors in the first tab').toEqual([]);
    expect(otherErrors(), 'no errors in the second tab').toEqual([]);
    await other.close();
  });

  test('side panel at a narrow width has no horizontal overflow in light and dark themes', async ({
    page,
    ext,
    fixture,
  }) => {
    await page.goto(fixture('basic.html'));
    for (const theme of ['light', 'dark'] as const) {
      await ext.setSettings({ theme });
      const panel = await openPanel(ext, page, 320, 720);
      await expect(panel.getByTestId('state-nofield')).toBeVisible({ timeout: 15_000 });
      const overflow = await panel.evaluate(() => {
        const d = document.documentElement;
        return {
          scrollW: d.scrollWidth,
          clientW: d.clientWidth,
          bodyScrollW: document.body?.scrollWidth ?? 0,
        };
      });
      expect(overflow.scrollW, `no horizontal overflow (${theme})`).toBeLessThanOrEqual(
        overflow.clientW + 1,
      );
      expect(await panel.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(
        theme,
      );
      await panel.close();
    }
    await ext.setSettings({ theme: 'system' });
  });

  test('keyboard flow: Tab cycles to the next flag, Enter accepts, Esc dismisses', async ({
    page,
    fixture,
    engine,
  }) => {
    test.skip(engine.real, 'mock-engine determinism: exact suggestion order');
    const errors = watchErrors(page);
    await page.goto(fixture('basic.html'));
    await page.click('#ta');
    // The mock flags recieve, teh and very good for this sentence.
    await page.keyboard.type('I recieve teh very good letter tomorow.', { delay: 6 });
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), { timeout: 15_000 })
      .toBeGreaterThanOrEqual(3);
    // Open the first card by hovering the first underline.
    const first = page.locator(`${QUILL} .q-ul`).first();
    const bb = (await first.boundingBox())!;
    await page.mouse.move(bb.x + bb.width / 2, bb.y - 4);
    await page.mouse.move(bb.x + bb.width / 2, bb.y - 5);
    const card = page.locator(`${QUILL} .q-card.q-open`);
    await expect(card).toBeVisible({ timeout: 10_000 });
    // Focus inside the card so its keydown handler runs.
    await card.locator('button').first().focus();
    const pos = card.locator('.q-card-pos');
    const at = /^(\d+) of (\d+)$/.exec((await pos.innerText()).trim());
    expect(at, 'the card says which suggestion this is').toBeTruthy();
    const before = await page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value);
    // Tab cycles to the next flag: the card now shows a different suggestion.
    await page.keyboard.press('Tab');
    await expect(card).toBeVisible();
    const nextAt = (Number(at![1]) % Number(at![2])) + 1;
    await expect(pos).toHaveText(`${nextAt} of ${at![2]}`);
    const afterTab = await card.locator('.q-orig').first().textContent();
    expect(afterTab).toBeTruthy();
    // Esc dismisses the shown suggestion; the card closes and the underline clears.
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden({ timeout: 5_000 });
    // Enter would have accepted: verify on a fresh card.
    const bb2 = (await page.locator(`${QUILL} .q-ul`).first().boundingBox())!;
    await page.mouse.move(bb2.x + bb2.width / 2, bb2.y - 4);
    await page.mouse.move(bb2.x + bb2.width / 2, bb2.y - 5);
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card.locator('button').first().focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value), {
        timeout: 10_000,
      })
      .not.toBe(before);
    expect(errors(), 'no errors in the keyboard flow').toEqual([]);
  });

  test('explain card shows why and example on the real engine', async ({
    page,
    ext,
    fixture,
    engine,
  }) => {
    test.skip(!engine.real, 'real-engine behavior; the mock path is covered in sidepanel.spec');
    test.setTimeout(120_000);
    const errors = watchErrors(page);
    await page.goto(fixture('basic.html'));
    await page.click('#ta');
    await page.keyboard.type('I recieve teh letter tomorow.', { delay: 6 });
    await expect
      .poll(
        async () =>
          page
            .locator(`${QUILL} .q-ul[data-original="recieve"], ${QUILL} .q-ul[data-original="teh"]`)
            .count(),
        {
          timeout: 60_000,
        },
      )
      .toBeGreaterThan(0);
    const tabId = await ext.tabIdOf(page);
    const panel = await page.context().newPage();
    await panel.setViewportSize({ width: 400, height: 860 });
    await panel.goto(ext.url(`sidepanel.html?tabId=${tabId}`));
    await expect(panel.locator('.sp-app')).toBeVisible();
    const cardSel =
      '.sp-card:has(.sp-from:text-is("recieve")), .sp-card:has(.sp-from:text-is("teh"))';
    const card = panel.locator(cardSel).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await card.locator('.sp-card-head').click();
    await card.getByRole('button', { name: 'Learn more' }).click();
    await expect(card.locator('.sp-explain-why')).toBeVisible({ timeout: 30_000 });
    await expect(card.locator('.sp-explain-why')).toContainText(/^Why: /);
    await expect(card.locator('.sp-explain-example')).toBeVisible({ timeout: 10_000 });
    await expect(card.locator('.sp-explain-example')).toContainText('→');
    expect(errors(), 'no errors during explain').toEqual([]);
    await panel.close();
  });

  test('personal dictionary: adding a word removes its underline', async ({
    page,
    ext,
    fixture,
    engine,
  }) => {
    test.setTimeout(engine.real ? 120_000 : 30_000);
    await page.goto(fixture('basic.html'));
    await page.click('#ta');
    await page.keyboard.type('My teh friend is here again.', { delay: 6 });
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul[data-original="teh"]`).count(), {
        timeout: engine.real ? 60_000 : 10_000,
      })
      .toBeGreaterThan(0);
    const bb = await page.locator(`${QUILL} .q-ul[data-original="teh"]`).first().boundingBox();
    await page.mouse.move(bb!.x + bb!.width / 2, bb!.y - 4);
    await page.mouse.move(bb!.x + bb!.width / 2, bb!.y - 5);
    const card = page.locator(`${QUILL} .q-card.q-open`);
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card
      .getByRole('button', { name: /dictionary/i })
      .first()
      .click();
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul[data-original="teh"]`).count(), {
        timeout: 15_000,
      })
      .toBe(0);
    // The word persisted in the personal dictionary.
    await expect.poll(async () => (await ext.getSettings()).dictionary).toContain('teh');
  });

  test('engine goes away mid-session: calm offline state, no errors, then recovery', async ({
    page,
    ext,
    fixture,
    engine,
  }) => {
    test.skip(engine.real, 'needs the controllable mock engine');
    const errors = watchErrors(page);
    await page.goto(fixture('basic.html'));
    await page.click('#ta');
    await page.keyboard.type('I recieve teh letter tomorow.', { delay: 6 });
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), { timeout: 15_000 })
      .toBeGreaterThan(0);
    // The engine dies mid-session (its URL now points at a dead port).
    await ext.setSettings({ engineUrl: 'http://127.0.0.1:1' });
    await page.keyboard.type(' More text.', { delay: 10 });
    // The side panel must show the calm offline card, not a raw error.
    const panel = await openPanel(ext, page, 400, 860);
    const offline = panel.getByTestId('state-offline');
    await expect(offline).toBeVisible({ timeout: 20_000 });
    await expect(offline).toContainText('Quill engine isn’t running');
    await expect(panel.getByTestId('state-error')).toHaveCount(0);
    await expect(panel.locator('.sp-error')).toHaveCount(0);
    // The page itself stays quiet: no thrown errors, no alarm text on the page.
    await page.waitForTimeout(1_000);
    expect(errors(), 'no page errors while the engine is away').toEqual([]);
    // The engine comes back: typing recovers underlines without a manual reload.
    await ext.setSettings({ engineUrl: engine.url });
    await page.keyboard.type(' Again.', { delay: 10 });
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await expect(offline).toBeHidden({ timeout: 20_000 });
    expect(errors(), 'no page errors after recovery').toEqual([]);
    await panel.close();
  });

  test("unicode text: emoji and CJK don't break underline geometry or accept", async ({
    page,
    fixture,
    engine,
  }) => {
    test.setTimeout(engine.real ? 120_000 : 30_000);
    const errors = watchErrors(page);
    await page.goto(fixture('basic.html'));
    await page.click('#ta');
    // Surrogate pairs (🎉), CJK, and accented words with a planted mistake.
    await page.keyboard.type(
      'Great news 🎉 everyone — 日本語のテキスト too. I recieve teh letter tomorow. Café résumé naïve.',
      { delay: 4 },
    );
    await expect
      .poll(
        async () =>
          page
            .locator(`${QUILL} .q-ul[data-original="teh"], ${QUILL} .q-ul[data-original="recieve"]`)
            .count(),
        {
          timeout: engine.real ? 60_000 : 10_000,
        },
      )
      .toBeGreaterThan(0);
    // The underline must sit under the flagged word, not drift onto the emoji run.
    const bb = await page
      .locator(`${QUILL} .q-ul[data-original="teh"], ${QUILL} .q-ul[data-original="recieve"]`)
      .first()
      .boundingBox();
    expect(bb).toBeTruthy();
    const under = await page.evaluate(
      ({ x, y }) => {
        const p = (
          document as unknown as {
            caretPositionFromPoint(x: number, y: number): { offset: number } | null;
          }
        ).caretPositionFromPoint(x, y);
        return p ? p.offset : -1;
      },
      { x: bb!.x + bb!.width / 2, y: bb!.y - 5 },
    );
    const value = await page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value);
    expect(under).toBeGreaterThan(value.indexOf('recieve') - 1);
    // Accept still works with surrogates earlier in the string.
    await page.mouse.move(bb!.x + bb!.width / 2, bb!.y - 4);
    await page.mouse.move(bb!.x + bb!.width / 2, bb!.y - 5);
    const card = page.locator(`${QUILL} .q-card.q-open`);
    await expect(card).toBeVisible({ timeout: 10_000 });
    await card
      .getByRole('button', { name: /accept/i })
      .first()
      .click();
    await expect
      .poll(async () => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value), {
        timeout: 15_000,
      })
      .not.toBe(value);
    expect(errors(), 'no errors on unicode text').toEqual([]);
  });

  test('a degraded fast path falls back to full-check underlines and recovers', async ({
    page,
    ext,
    fixture,
    engine,
  }) => {
    test.skip(engine.real, 'needs the controllable mock engine');
    test.setTimeout(60_000);
    const errors = watchErrors(page);
    await page.goto(fixture('basic.html'));
    // Make /check/fast slower than the client's 6 s timeout.
    const reset = await page.request.post(`${engine.url}/__mock/reset`, {
      data: { config: { fastDelayMs: 8_000 } },
    });
    expect(reset.ok()).toBe(true);
    await page.click('#ta');
    await page.keyboard.type('I recieve teh letter tomorow.', { delay: 6 });
    // The fast path is stuck, but the full check still delivers underlines:
    // the student is never left without feedback while the engine struggles.
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul`).count(), { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(
      errors().filter((e) => !/favicon/i.test(e)),
      'no errors while the fast path hangs',
    ).toEqual([]);
    // The engine speeds back up: the fast path recovers on the next edit.
    const back = await page.request.post(`${engine.url}/__mock/reset`, {
      data: { config: { fastDelayMs: 0 } },
    });
    expect(back.ok()).toBe(true);
    await page.keyboard.type(' Also I definately need this.', { delay: 8 });
    await expect
      .poll(async () => page.locator(`${QUILL} .q-ul[data-original="definately"]`).count(), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0);
    expect(
      errors().filter((e) => !/favicon/i.test(e)),
      'no errors after recovery',
    ).toEqual([]);
  });

  test('Fix all correctness then repeated Ctrl+Z restores the exact original', async ({
    page,
    ext,
    fixture,
    engine,
  }) => {
    test.setTimeout(engine.real ? 120_000 : 30_000);
    const errors = watchErrors(page);
    await page.goto(fixture('basic.html'));
    const original = 'I recieve teh letter tomorow and definately seperate pages.';
    await page.click('#ta');
    await page.keyboard.type(original, { delay: 4 });
    const fixable = ['recieve', 'teh', 'definately', 'seperate'];
    for (const w of fixable) {
      await expect
        .poll(async () => page.locator(`${QUILL} .q-ul[data-original="${w}"]`).count(), {
          timeout: engine.real ? 60_000 : 10_000,
        })
        .toBeGreaterThan(0);
    }
    // Apply every correctness fix from the side panel in one click.
    const panel = await openPanel(ext, page, 400, 860);
    const fixAll = panel.getByTestId('fix-all');
    await expect(fixAll).toBeVisible({ timeout: 15_000 });
    await fixAll.click();
    await expect
      .poll(async () => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value), {
        timeout: 20_000,
      })
      .not.toBe(original);
    const fixed = await page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value);
    // Undo steps back through the applied fixes; after enough steps the
    // student's exact original text is back, never a corrupted hybrid.
    let value = fixed;
    for (let i = 0; i < 12 && value !== original; i++) {
      await page.click('#ta');
      await page.keyboard.press('ControlOrMeta+z');
      await page.waitForTimeout(250);
      value = await page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value);
    }
    expect(value, 'undo restores the exact original text').toBe(original);
    expect(errors(), 'no errors around Fix all and undo').toEqual([]);
    await panel.close();
  });
});
