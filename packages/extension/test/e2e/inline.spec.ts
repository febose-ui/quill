// Inline checker: underlines, hover card, accept/dismiss/dictionary, badge,
// offline state, debouncing, fixed containers, side-panel commands.
import { test, expect, QUILL } from './harness';
import type { Locator, Page } from '@playwright/test';
import { panelPort } from './panel-port';

const ERR = 'I recieve teh letter tomorow. This is very good.';
const RED = 'rgb(229, 72, 77)';
const GREEN = 'rgb(31, 157, 107)';

const ul = (page: Page, original: string): Locator =>
  page.locator(`${QUILL} .q-ul[data-original="${original}"]`);
const allUl = (page: Page): Locator => page.locator(`${QUILL} .q-ul`);
const badge = (page: Page): Locator => page.locator(`${QUILL} .q-badge`);
const card = (page: Page): Locator => page.locator(`${QUILL} .q-card.q-open`);

// Everything below asserts the mock engine's deterministic rules.
test.skip(({ engine }) => engine.real, 'mock-engine assertions');

async function typeInto(page: Page, sel: string, text: string) {
  await page.click(sel);
  await page.keyboard.type(text);
}

/** Wait for Quill's finite UI animations (underline draw-in, card fade) so geometry is final. */
async function settled(page: Page) {
  await page.evaluate(() => {
    const root = document.querySelector('quill-root')?.shadowRoot;
    if (!root) return;
    return Promise.all(
      root
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ).then(() => {});
  });
}

/** Text offset under a viewport point (textarea/input give offsets into their value). */
async function offsetAt(page: Page, x: number, y: number): Promise<number | null> {
  return page.evaluate(
    ([x, y]) => {
      const p = (
        document as unknown as {
          caretPositionFromPoint(x: number, y: number): { offset: number } | null;
        }
      ).caretPositionFromPoint(x, y);
      return p ? p.offset : null;
    },
    [x, y] as const,
  );
}

/**
 * The underline for `word` in a textarea/input sits under that word: the caret
 * offsets at its left edge, middle and right edge (just above the line) fall
 * inside the word, and its top is at the bottom of the text line.
 */
async function expectUnderValueWord(page: Page, fieldSel: string, word: string, nth = 0) {
  await expect(ul(page, word).first()).toBeVisible();
  await settled(page);
  // Only underlines drawn over this field (other fields may flag the same word).
  const fr = (await page.locator(fieldSel).boundingBox())!;
  let boxes: { x: number; y: number; width: number; height: number }[] = [];
  // Re-read until settled: a check answer can replace the node between the wait above and these reads.
  await expect
    .poll(
      async () => {
        boxes = [];
        await settled(page);
        for (const l of await ul(page, word).all()) {
          const bb = await l.boundingBox();
          if (
            bb &&
            bb.x >= fr.x - 1 &&
            bb.x + bb.width <= fr.x + fr.width + 1 &&
            bb.y >= fr.y - 1 &&
            bb.y <= fr.y + fr.height + 1
          )
            boxes.push(bb);
        }
        return boxes.length;
      },
      { message: `underlines for "${word}" inside ${fieldSel}` },
    )
    .toBeGreaterThan(nth);
  boxes.sort((a, b) => a.y - b.y || a.x - b.x);
  const b = boxes[nth]!;
  const text = await page.$eval(fieldSel, (el) => (el as HTMLTextAreaElement).value);
  let idx = -1;
  for (let i = 0; i <= nth; i++) idx = text.indexOf(word, idx + 1);
  const y = b.y - 5;
  const mid = await offsetAt(page, b.x + b.width / 2, y);
  const left = await offsetAt(page, b.x + 1.5, y);
  const right = await offsetAt(page, b.x + b.width - 1.5, y);
  expect(mid, `middle of "${word}"`).toBeGreaterThan(idx);
  expect(mid!).toBeLessThan(idx + word.length);
  expect(left!, `left edge of "${word}"`).toBeGreaterThanOrEqual(idx);
  expect(left!).toBeLessThanOrEqual(idx + 1);
  expect(right!, `right edge of "${word}"`).toBeGreaterThanOrEqual(idx + word.length - 1);
  expect(right!).toBeLessThanOrEqual(idx + word.length);
}

/** Viewport rect of `word` inside a contenteditable (from a real DOM Range). */
async function ceWordRect(page: Page, sel: string, word: string) {
  return page.evaluate(
    ([sel, word]) => {
      const root = document.querySelector(sel)!;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
        const i = n.data.indexOf(word);
        if (i >= 0) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + word.length);
          return r.getBoundingClientRect().toJSON() as {
            x: number;
            y: number;
            width: number;
            height: number;
            bottom: number;
          };
        }
      }
      return null;
    },
    [sel, word] as const,
  );
}

async function hoverUnderline(page: Page, word: string) {
  const b = (await ul(page, word).first().boundingBox())!;
  await page.mouse.move(b.x + b.width / 2 - 3, b.y - 4);
  await page.mouse.move(b.x + b.width / 2, b.y - 5);
}

function requests(
  engine: { mock: { state: { requests: { path: string; body: any }[] } } | null },
  path: string,
) {
  return engine.mock!.state.requests.filter((r) => r.path === path);
}

// ------------------------------------------------------------------ underlines

test('textarea: underlines in category colours under the right words', async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(allUl(page)).toHaveCount(3);
  await expect(ul(page, 'recieve')).toHaveCSS('background-color', RED);
  await expect(ul(page, 'teh')).toHaveCSS('background-color', RED);
  await expect(ul(page, 'very good')).toHaveCSS('background-color', GREEN);
  for (const w of ['recieve', 'teh', 'very good']) await expectUnderValueWord(page, '#ta', w);
  const b = (await ul(page, 'teh').boundingBox())!;
  expect(b.height).toBeCloseTo(2, 0);
});

test('input: underlines under the right words', async ({ page, fixture }) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#inp', ERR);
  await expect(allUl(page)).toHaveCount(3);
  for (const w of ['recieve', 'teh', 'very good']) await expectUnderValueWord(page, '#inp', w);
});

test("contenteditable: underlines match the words' DOM rects", async ({ page, fixture }) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ce', ERR);
  await expect(allUl(page)).toHaveCount(3);
  await settled(page);
  for (const w of ['recieve', 'teh', 'very good']) {
    const want = (await ceWordRect(page, '#ce', w))!;
    const got = (await ul(page, w).boundingBox())!;
    expect(Math.abs(got.x - want.x), `x of ${w}`).toBeLessThan(2);
    expect(Math.abs(got.width - want.width), `width of ${w}`).toBeLessThan(2);
    expect(Math.abs(got.y - (want.bottom - 1)), `y of ${w}`).toBeLessThan(3);
  }
  await expect(ul(page, 'very good')).toHaveCSS('background-color', GREEN);
});

test('underlines track typing before the next check arrives', async ({ page, fixture, engine }) => {
  engine.mock!.state.checkDelayMs = 250;
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', 'Hello teh world');
  await expect(ul(page, 'teh')).toHaveCount(1);
  const before = (await ul(page, 'teh').boundingBox())!;
  // Make checks slow so only the local shift can move the underline.
  await page.evaluate(async (url) => {
    await fetch(url + '/__mock/config', {
      method: 'POST',
      body: JSON.stringify({ checkDelayMs: 4000 }),
    });
  }, engine.url);
  await page.keyboard.press('Home');
  await page.keyboard.press('ControlOrMeta+ArrowUp');
  await page.keyboard.type('Well, ');
  // Checks now take 4 s, so moving within 2.5 s can only be the local shift (the slack is for loaded CI machines).
  await expect
    .poll(async () => (await ul(page, 'teh').boundingBox())?.x ?? 0, { timeout: 2500 })
    .toBeGreaterThan(before.x + 20);
  await expectUnderValueWord(page, '#ta', 'teh');
  engine.mock!.state.checkDelayMs = 250;
});

test('underlines follow textarea scroll, scroll containers and page scroll; hidden text is clipped', async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('inline-scroll.html'));
  const lines = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} is here.`);
  lines[1] = 'Line 2 has teh typo.';
  lines[12] = 'Line 13 has a wierd word.';
  await page.click('#ta');
  await page.keyboard.insertText(lines.join('\n'));
  await expect(allUl(page)).toHaveCount(2);
  // The textarea is scrolled to the caret (bottom): line 2 is scrolled out and clipped.
  const field = page.locator(`${QUILL} .q-field[data-kind="textarea"]`).first();
  const fb = (await field.boundingBox())!;
  const tehBox = await ul(page, 'teh').boundingBox();
  expect(
    tehBox === null || tehBox.y + tehBox.height <= fb.y + 0.5 || tehBox.y >= fb.y + fb.height,
  ).toBe(true);
  await expectUnderValueWord(page, '#ta', 'wierd');
  // Scroll the textarea to the top: "teh" comes into view, "wierd" goes out.
  await page.$eval('#ta', (el) => {
    el.scrollTop = 0;
  });
  await expect
    .poll(async () => {
      const b = await ul(page, 'teh').boundingBox();
      return b ? b.y : -1;
    })
    .toBeGreaterThan(fb.y);
  await expectUnderValueWord(page, '#ta', 'teh');
  // Page scroll: document-positioned underlines move with the page.
  await page.mouse.move(5, 5);
  await page.evaluate(() => window.scrollBy(0, 60));
  await expectUnderValueWord(page, '#ta', 'teh');

  // A textarea inside a scrolling container.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#inner');
  await page.keyboard.insertText('Inside a box: teh end.');
  await expect(ul(page, 'teh')).toHaveCount(2);
  await expectUnderValueWord(page, '#inner', 'teh');
  await page.$eval('#box', (el) => {
    el.scrollTop = 30;
  });
  await page.waitForTimeout(100);
  await expectUnderValueWord(page, '#inner', 'teh');
  // Scrolled out of the container entirely: clipped away.
  await page.$eval('#box', (el) => {
    el.scrollTop = 300;
  });
  await page.waitForTimeout(100);
  const boxRect = (await page.locator('#box').boundingBox())!;
  const vis = await page.evaluate(() => {
    const root = document.querySelector('quill-root')!.shadowRoot!;
    const fields = [...root.querySelectorAll<HTMLElement>('.q-field')];
    return fields.map((f) => ({
      display: getComputedStyle(f).display,
      r: f.getBoundingClientRect().toJSON(),
    }));
  });
  for (const f of vis) {
    if (f.display === 'none') continue;
    // No visible underline container may extend outside the box's padding area horizontally/vertically.
    if (f.r.x >= boxRect.x && f.r.x <= boxRect.x + boxRect.width && f.r.height > 0) {
      expect(f.r.y + f.r.height).toBeLessThanOrEqual(boxRect.y + boxRect.height + 1);
    }
  }
});

test('scrollable contenteditable keeps underlines aligned while it scrolls', async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('inline-scroll.html'));
  await page.click('#ce2');
  for (let i = 1; i <= 8; i++) {
    await page.keyboard.insertText(i === 2 ? 'Second line has teh typo.' : `Line ${i}.`);
    if (i < 8) await page.keyboard.press('Enter');
  }
  await expect(ul(page, 'teh')).toHaveCount(1);
  await page.$eval('#ce2', (el) => {
    el.scrollTop = 0;
  });
  await page.waitForTimeout(80);
  const want = (await ceWordRect(page, '#ce2', 'teh'))!;
  const got = (await ul(page, 'teh').boundingBox())!;
  expect(Math.abs(got.x - want.x)).toBeLessThan(2);
  expect(Math.abs(got.y - (want.bottom - 1))).toBeLessThan(3);
});

test('a field inside a position:fixed container keeps underlines aligned on page scroll', async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('inline-fixed.html'));
  await typeInto(page, '#fx', 'Please recieve teh files.');
  await expect(allUl(page)).toHaveCount(2);
  await expect(page.locator(`${QUILL} .q-field`).first()).toHaveCSS('position', 'fixed');
  await expectUnderValueWord(page, '#fx', 'teh');
  const before = (await ul(page, 'teh').boundingBox())!;
  await page.mouse.wheel(0, 1200);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  // Same viewport position immediately (no lag), still under the word.
  const after = (await ul(page, 'teh').boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(0.5);
  await expectUnderValueWord(page, '#fx', 'teh');
  // The badge is fixed too.
  await expect(page.locator(`${QUILL} .q-badge-wrap`)).toHaveCSS('position', 'fixed');
});

test('fields inside a same-origin iframe are checked, and the fix applies there', async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('inline-iframe.html'));
  const frame = page.frameLocator('#frame');
  await frame.locator('#ta').click();
  await page.keyboard.type(ERR);
  const fu = (o: string) => frame.locator(`quill-root .q-ul[data-original="${o}"]`);
  await expect(fu('teh')).toHaveCount(1);
  await expect(frame.locator('quill-root .q-badge')).toBeVisible();
  // The underline sits under the word inside the frame.
  const b = (await fu('teh').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2 - 3, b.y - 4);
  await page.mouse.move(b.x + b.width / 2, b.y - 5);
  await expect(frame.locator('quill-root .q-card.q-open')).toBeVisible();
  // Click like a person does: move onto the button and press (Playwright's locator click retries forever on
  // shadow-root elements inside iframes; the real mouse path is what matters).
  const ab = (await frame.locator('quill-root .q-card.q-open [data-act="accept"]').boundingBox())!;
  await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2, { steps: 6 });
  await page.mouse.down();
  await page.mouse.up();
  await expect
    .poll(() => frame.locator('#ta').inputValue())
    .toBe('I recieve the letter tomorow. This is very good.');
  // Nothing was drawn in the top document.
  expect(
    await page.evaluate(
      () => document.querySelector('quill-root')?.shadowRoot?.querySelectorAll('.q-ul').length ?? 0,
    ),
  ).toBe(0);
});

test('fields inside open shadow roots are checked', async ({ page, fixture }) => {
  await page.goto(fixture('inline-shadow.html'));
  await page.locator('#host textarea').click();
  await page.keyboard.type('This is teh one.');
  await expect(ul(page, 'teh')).toHaveCount(1);
  const b = (await ul(page, 'teh').boundingBox())!;
  const ta = (await page.locator('#host textarea').boundingBox())!;
  expect(b.x).toBeGreaterThan(ta.x);
  expect(b.y).toBeGreaterThan(ta.y);
  expect(b.y).toBeLessThan(ta.y + 40);
});

test('email and password fields are ignored', async ({ page, fixture, engine }) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#email', 'teh recieve');
  await typeInto(page, '#pw', 'teh recieve');
  await page.waitForTimeout(700);
  expect(requests(engine, '/check/fast')).toHaveLength(0);
  expect(requests(engine, '/check')).toHaveLength(0);
  await expect(allUl(page)).toHaveCount(0);
  await expect(page.locator(`${QUILL} .q-badge-wrap.q-show`)).toHaveCount(0);
});

// ------------------------------------------------------------------ checking

test('/check/fast and /check are debounced while typing', async ({ page, fixture, engine }) => {
  await page.goto(fixture('basic.html'));
  await page.click('#ta');
  await page.keyboard.type('Abcdefghij klmnopqrs', { delay: 25 });
  await expect(badge(page)).toHaveAttribute('data-state', 'clean', { timeout: 5000 });
  const fast = requests(engine, '/check/fast');
  const full = requests(engine, '/check');
  expect(fast.length).toBeGreaterThanOrEqual(1);
  expect(fast.length).toBeLessThanOrEqual(3);
  expect(full.length).toBeLessThanOrEqual(2);
  // Requests carry language, dictionary and goals from the settings.
  expect(fast.at(-1)!.body).toMatchObject({
    text: 'Abcdefghij klmnopqrs',
    language: 'en-GB',
    dictionary: [],
  });
  expect(full.at(-1)!.body).toMatchObject({
    text: 'Abcdefghij klmnopqrs',
    language: 'en-GB',
    goals: { audience: 'general' },
  });
});

test('results for stale text are shifted onto the current text', async ({
  page,
  fixture,
  engine,
}) => {
  await page.goto(fixture('basic.html'));
  engine.mock!.state.checkDelayMs = 1200;
  await typeInto(page, '#ta', 'Say teh word');
  await expect(ul(page, 'teh')).toHaveCount(1); // from /check/fast
  // A full check for "Say teh word" is in flight; type in front of it.
  await expect.poll(() => requests(engine, '/check').length, { timeout: 4000 }).toBeGreaterThan(0);
  await page.keyboard.press('ControlOrMeta+ArrowUp');
  await page.keyboard.type('Ok. ');
  await page.waitForTimeout(1300);
  await expect(ul(page, 'teh')).toHaveCount(1);
  await expectUnderValueWord(page, '#ta', 'teh');
  engine.mock!.state.checkDelayMs = 250;
});

test('engine offline: no underlines, grey offline badge with help tooltip; recovers on typing', async ({
  page,
  fixture,
  ext,
  engine,
}) => {
  await ext.setSettings({ engineUrl: 'http://127.0.0.1:1' });
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(badge(page)).toHaveAttribute('data-state', 'offline', { timeout: 6000 });
  await expect(allUl(page)).toHaveCount(0);
  await expect(page.locator(`${QUILL} .q-tip`)).toHaveText(
    "Quill engine isn't running — open the Quill popup for help",
  );
  await expect(badge(page)).toHaveCSS('background-color', 'rgb(139, 141, 152)');
  // Engine back: the next keystroke brings the underlines back.
  await ext.setSettings({ engineUrl: engine.url });
  await page.keyboard.type(' Ok');
  await expect(allUl(page)).toHaveCount(3, { timeout: 6000 });
  await expect(badge(page)).toHaveAttribute('data-state', 'count');
});

// ------------------------------------------------------------------ hover card

test('hovering an underline shows the card; it hides after the mouse leaves; Esc closes', async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(ul(page, 'teh')).toHaveCount(1);
  await hoverUnderline(page, 'teh');
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('.q-card-title')).toHaveText('Spelling');
  await expect(card(page).locator('.q-orig')).toHaveText('teh');
  await expect(card(page).locator('.q-chip')).toHaveText(['the']);
  await expect(card(page).locator('[data-act="dictionary"]')).toBeVisible();
  await expect(page.locator(`${QUILL} .q-hl[data-sid]`)).toHaveCount(1);
  // Card sits below the word.
  const cb = (await card(page).boundingBox())!;
  const ub = (await ul(page, 'teh').boundingBox())!;
  expect(cb.y).toBeGreaterThan(ub.y);
  // The mouse can travel onto the card and it stays.
  await page.mouse.move(cb.x + 20, cb.y + 10, { steps: 4 });
  await page.waitForTimeout(400);
  await expect(card(page)).toBeVisible();
  // Away: hides after a short grace period.
  await page.mouse.move(700, 600);
  await expect(card(page)).toHaveCount(0, { timeout: 2000 });
  // Esc closes.
  await hoverUnderline(page, 'very good');
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('.q-chip')).toHaveText(['excellent', 'great']);
  await expect(card(page).locator('[data-act="dictionary"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  // Focus never left the field.
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('ta');
});

test('clicking an underlined word opens the card; Learn more loads the explanation', async ({
  page,
  fixture,
  engine,
}) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(ul(page, 'recieve')).toHaveCount(1);
  const b = (await ul(page, 'recieve').boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y - 5);
  await expect(card(page)).toBeVisible({ timeout: 1000 });
  await expect(card(page).locator('.q-card-title')).toHaveText('Spelling');
  await card(page).locator('[data-act="learn"]').click();
  await expect(card(page).locator('.q-explain-text')).toBeVisible();
  await expect(card(page).locator('.q-explain-text')).toContainText('recieve');
  await expect(card(page).locator('.q-shimmer')).toHaveCount(0);
  expect(requests(engine, '/explain')).toHaveLength(1);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('ta');
});

// ------------------------------------------------------------------ accept / dismiss / dictionary

for (const sel of ['#ta', '#inp', '#ce']) {
  test(`accept fixes the text in ${sel} and undo restores it`, async ({
    page,
    fixture,
    engine,
  }) => {
    await page.goto(fixture('basic.html'));
    await typeInto(page, sel, ERR);
    await expect(ul(page, 'teh')).toHaveCount(1);
    await hoverUnderline(page, 'teh');
    await card(page).locator('[data-act="accept"]').click();
    const read = () =>
      page.$eval(sel, (el) =>
        el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
          ? el.value
          : (el as HTMLElement).innerText,
      );
    await expect.poll(read).toBe('I recieve the letter tomorow. This is very good.');
    await expect(ul(page, 'teh')).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
    // Other underlines stay where their words are.
    await expect(ul(page, 'recieve')).toHaveCount(1);
    if (sel !== '#ce') await expectUnderValueWord(page, sel, 'very good');
    await expect
      .poll(() =>
        engine.mock!.state.stats.events.map(
          (e: { type: string; category?: string }) => `${e.type}:${e.category}`,
        ),
      )
      .toContain('accepted:correctness');
    // Native undo restores the original.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(read).toBe(ERR);
    await expect(ul(page, 'teh')).toHaveCount(1, { timeout: 4000 });
  });
}

test('choosing a non-first replacement chip applies it', async ({ page, fixture }) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(ul(page, 'very good')).toHaveCount(1);
  await hoverUnderline(page, 'very good');
  await card(page).locator('.q-chip', { hasText: 'great' }).click();
  await expect
    .poll(() => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value))
    .toBe('I recieve teh letter tomorow. This is great.');
});

test('dismiss removes the underline and it does not come back after a recheck', async ({
  page,
  fixture,
  engine,
}) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(ul(page, 'teh')).toHaveCount(1);
  await expect.poll(() => requests(engine, '/check').length).toBeGreaterThan(0);
  await hoverUnderline(page, 'teh');
  await card(page).locator('[data-act="dismiss"]').click();
  await expect(ul(page, 'teh')).toHaveCount(0);
  await expect(badge(page).locator('.q-badge-count')).toHaveText('2');
  await expect
    .poll(() => engine.mock!.state.stats.events.map((e: { type: string }) => e.type))
    .toContain('dismissed');
  const n = requests(engine, '/check').length;
  await page.keyboard.type(' More words.');
  await expect.poll(() => requests(engine, '/check').length, { timeout: 5000 }).toBeGreaterThan(n);
  await expect(badge(page)).toHaveAttribute('data-state', 'count', { timeout: 4000 });
  await page.waitForTimeout(500);
  await expect(ul(page, 'teh')).toHaveCount(0);
  await expect(ul(page, 'recieve')).toHaveCount(1);
});

test('add to dictionary persists to settings and removes the underline', async ({
  page,
  fixture,
  ext,
  engine,
}) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(ul(page, 'recieve')).toHaveCount(1);
  await hoverUnderline(page, 'recieve');
  await card(page).locator('[data-act="dictionary"]').click();
  await expect(ul(page, 'recieve')).toHaveCount(0);
  await expect.poll(async () => (await ext.getSettings()).dictionary).toEqual(['recieve']);
  // The recheck sends the dictionary and the word stays clean.
  await expect
    .poll(
      () => requests(engine, '/check').some((r) => (r.body.dictionary ?? []).includes('recieve')),
      { timeout: 5000 },
    )
    .toBe(true);
  await page.waitForTimeout(400);
  await expect(ul(page, 'recieve')).toHaveCount(0);
  await expect(ul(page, 'teh')).toHaveCount(1);
});

// ------------------------------------------------------------------ badge

test("badge shows the count in the worst category's colour, then a check when clean", async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', ERR);
  await expect(badge(page)).toHaveAttribute('data-state', 'count');
  await expect(badge(page).locator('.q-badge-count')).toHaveText('3');
  await expect(badge(page)).toHaveCSS('background-color', 'rgb(200, 48, 47)');
  // Badge inside the field's bottom-right corner (8px inset).
  const bb = (await badge(page).boundingBox())!;
  const tb = (await page.locator('#ta').boundingBox())!;
  expect(Math.round(tb.x + tb.width - (bb.x + bb.width))).toBe(8);
  expect(Math.round(tb.y + tb.height - (bb.y + bb.height))).toBe(8);
  expect(bb.width).toBe(26);
  // Only an engagement issue left: green.
  await page.fill('#ta', 'I receive the letter tomorrow. This is very good.');
  await expect(badge(page).locator('.q-badge-count')).toHaveText('1', { timeout: 4000 });
  await expect(badge(page)).toHaveCSS('background-color', 'rgb(21, 122, 85)');
  // Clean.
  await page.fill('#ta', 'I receive the letter tomorrow. This is excellent.');
  await expect(badge(page)).toHaveAttribute('data-state', 'clean', { timeout: 4000 });
  await expect(badge(page).locator('svg')).toBeVisible();
  // Hidden when the field loses focus, shown again on focus.
  await page.click('h1');
  await expect(page.locator(`${QUILL} .q-badge-wrap`)).toBeHidden();
  await page.click('#ta');
  await expect(page.locator(`${QUILL} .q-badge-wrap`)).toBeVisible();
});

test('badge setting off hides the badge; small fields get none', async ({ page, fixture, ext }) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', 'teh');
  await expect(badge(page)).toBeVisible();
  await ext.setSettings({ showBadge: false });
  await expect(page.locator(`${QUILL} .q-badge-wrap`)).toBeHidden();
  await expect(ul(page, 'teh')).toHaveCount(1);
  await ext.setSettings({ showBadge: true });
  await expect(badge(page)).toBeVisible();
  await page.$eval('#ta', (el) => {
    (el as HTMLElement).style.height = '20px';
  });
  await expect(page.locator(`${QUILL} .q-badge-wrap`)).toBeHidden();
});

// ------------------------------------------------------------------ side panel link

test('publishes DocState and fixes all correctness issues via the side panel command path', async ({
  page,
  fixture,
  ext,
  context,
}) => {
  await page.goto(fixture('basic.html'));
  await typeInto(page, '#ta', 'Hello thier freind, I recieve teh letter. This is very good.');
  await expect(allUl(page)).toHaveCount(5);
  const p = await panelPort(page, ext, context);
  await expect
    .poll(async () => (await p.lastState())?.score ?? null, { timeout: 5000 })
    .not.toBeNull();
  const st = await p.lastState();
  expect(st).toMatchObject({
    mode: 'field',
    status: 'ok',
    title: 'Basic fields',
    text: 'Hello thier freind, I recieve teh letter. This is very good.',
  });
  expect(st.suggestions.map((s: { original: string }) => s.original)).toEqual([
    'thier',
    'freind',
    'recieve',
    'teh',
    'very good',
  ]);
  expect(st.counts).toMatchObject({ correctness: 4, engagement: 1 });
  expect(st.stats.words).toBeGreaterThan(5);
  const res = await p.command({ kind: 'fixAll', category: 'correctness' });
  expect(res).toMatchObject({ ok: true, data: { applied: 4 } });
  await expect
    .poll(() => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value))
    .toBe('Hello their friend, I receive the letter. This is very good.');
  await expect(allUl(page)).toHaveCount(1);
  await expectUnderValueWord(page, '#ta', 'very good');
  await expect.poll(async () => (await p.lastState())?.suggestions.length).toBe(1);
  // One undo step per fix; all of them restore the original.
  await page.bringToFront();
  await page.click('#ta');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+z');
  await expect
    .poll(() => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value))
    .toBe('Hello thier freind, I recieve teh letter. This is very good.');
});

test('side panel apply / dismiss / focus / selection / insert commands', async ({
  page,
  fixture,
  ext,
  context,
}) => {
  await page.goto(fixture('inline-scroll.html'));
  const lines = Array.from({ length: 14 }, (_, i) => `Line ${i + 1} is here.`);
  lines[1] = 'Line 2 has teh typo.';
  lines[12] = 'Line 13 has a wierd word.';
  await page.click('#ta');
  await page.keyboard.insertText(lines.join('\n'));
  await expect(allUl(page)).toHaveCount(2);
  const p = await panelPort(page, ext, context);
  await expect.poll(async () => (await p.lastState())?.suggestions.length ?? 0).toBe(2);
  const st = await p.lastState();
  const teh = st.suggestions.find((s: { original: string }) => s.original === 'teh');
  const wierd = st.suggestions.find((s: { original: string }) => s.original === 'wierd');

  // focus: scrolls the textarea so "teh" is visible and selects it.
  expect(await page.$eval('#ta', (el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await p.command({ kind: 'focus', suggestionId: teh.id })).toMatchObject({ ok: true });
  await expect
    .poll(() =>
      page.$eval('#ta', (el) => {
        const t = el as HTMLTextAreaElement;
        return t.value.slice(t.selectionStart, t.selectionEnd);
      }),
    )
    .toBe('teh');
  await expect.poll(() => page.$eval('#ta', (el) => el.scrollTop)).toBe(0);
  await expectUnderValueWord(page, '#ta', 'teh');
  expect(await p.command({ kind: 'getSelectionText' })).toMatchObject({
    ok: true,
    data: { text: 'teh', start: teh.start, end: teh.end },
  });

  // apply (via panel) and dismiss.
  expect(await p.command({ kind: 'apply', suggestionId: teh.id })).toMatchObject({
    ok: true,
    data: { applied: true },
  });
  await expect
    .poll(() => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value.split('\n')[1]))
    .toBe('Line 2 has the typo.');
  expect(await p.command({ kind: 'dismiss', suggestionId: wierd.id })).toMatchObject({ ok: true });
  await expect(allUl(page)).toHaveCount(0);
  expect(await p.command({ kind: 'apply', suggestionId: 'nope' })).toMatchObject({ ok: false });

  // insertText at the selection / replacing it.
  await page.$eval('#ta', (el) => {
    const t = el as HTMLTextAreaElement;
    t.setSelectionRange(0, 4);
  });
  expect(
    await p.command({ kind: 'insertText', text: 'Row', replaceSelection: true }),
  ).toMatchObject({ ok: true });
  await expect
    .poll(() => page.$eval('#ta', (el) => (el as HTMLTextAreaElement).value.split('\n')[0]))
    .toBe('Row 1 is here.');
  expect(await p.command({ kind: 'recheck' })).toMatchObject({ ok: true });
});

// ------------------------------------------------------------------ performance

test('stays responsive with a 2,000-word textarea and contenteditable', async ({
  page,
  fixture,
  engine,
}) => {
  await page.goto(fixture('inline-long.html'));
  const para =
    'We recieve teh reports every week and this is very good for the team. It helps us plan the next steps in order to ship on time. ';
  const words = para.trim().split(/\s+/).length;
  const reps = Math.ceil(2000 / words);
  await page.evaluate(
    ([para, reps]) => {
      (window as unknown as { __long: number[] }).__long = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries())
          (window as unknown as { __long: number[] }).__long.push(e.duration);
      }).observe({ type: 'longtask', buffered: false });
      const ta = document.querySelector<HTMLTextAreaElement>('#long')!;
      ta.value = Array.from({ length: reps }, (_, i) => para + (i % 4 === 3 ? '\n\n' : '')).join(
        '',
      );
      const ce = document.querySelector<HTMLElement>('#longce')!;
      for (let i = 0; i < reps; i++) {
        const p = document.createElement('p');
        p.textContent = para;
        ce.appendChild(p);
      }
    },
    [para, reps] as const,
  );
  for (const [sel, kind] of [
    ['#long', 'textarea'],
    ['#longce', 'contenteditable'],
  ] as const) {
    await page.click(sel);
    // Caret to the very end (Ctrl/Meta+End isn't "end of document" on every platform).
    await page.$eval(sel, (el) => {
      if (el instanceof HTMLTextAreaElement) {
        el.setSelectionRange(el.value.length, el.value.length);
        return;
      }
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      const s = getSelection()!;
      s.removeAllRanges();
      s.addRange(r);
    });
    const n = reps * 4; // recieve, teh, very good, in order to
    // One node per drawn line box: count distinct suggestions (a phrase can wrap onto two lines).
    const ids = () =>
      page.locator(`${QUILL} .q-field[data-kind="${kind}"] .q-ul`).evaluateAll((els) => {
        const per = new Map<string, number>();
        for (const e of els)
          per.set(e.getAttribute('data-sid')!, (per.get(e.getAttribute('data-sid')!) ?? 0) + 1);
        return { distinct: per.size, maxNodes: Math.max(0, ...per.values()) };
      });
    await expect.poll(async () => (await ids()).distinct, { timeout: 10000 }).toBe(n);
    await page.evaluate(() => {
      (window as unknown as { __long: number[] }).__long = [];
    });
    const t0 = Date.now();
    // The text already ends in a space; a leading one would (rightly) be flagged as a double space.
    await page.keyboard.type('More text typed at the end teh', { delay: 15 });
    await page.waitForTimeout(400);
    const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
    console.log(
      `[perf] ${kind}: ${n} underlines, typing took ${Date.now() - t0} ms, long tasks: ${JSON.stringify(long.map(Math.round))}`,
    );
    expect(Math.max(0, ...long), `longest task while typing in the ${kind}`).toBeLessThan(120);
    await expect.poll(async () => (await ids()).distinct, { timeout: 6000 }).toBe(n + 1);
    // No leftover nodes: a short phrase never spans more than two lines.
    expect((await ids()).maxNodes).toBeLessThanOrEqual(2);
  }
});

test('a fix is dropped when the text moves while it is being applied', async ({
  page,
  fixture,
  engine,
}) => {
  test.skip(engine.real, 'mock-engine assertions');
  await page.goto(fixture('basic.html'));
  await page.locator('#ce').click();
  await page.keyboard.insertText('I recieve letters every day.');
  await expect(page.locator(`${QUILL} .q-ul`)).toHaveCount(1);
  const word = await page.locator('#ce').evaluate((ce) => {
    const node = document.createTreeWalker(ce, NodeFilter.SHOW_TEXT).nextNode() as Text;
    // A co-author's edit that lands between selecting the word and replacing it.
    const onSelect = () => {
      if (getSelection()!.toString() !== 'recieve') return;
      document.removeEventListener('selectionchange', onSelect);
      node.insertData(0, 'Yesterday at noon ');
    };
    document.addEventListener('selectionchange', onSelect);
    const r = document.createRange();
    r.setStart(node, 3);
    r.setEnd(node, 7);
    const b = r.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.mouse.move(word.x, word.y);
  await page
    .locator(`${QUILL} .q-card`)
    .getByRole('button', { name: 'Accept', exact: true })
    .click();
  await expect(page.locator('#ce')).toHaveText('Yesterday at noon I recieve letters every day.');
  // The suggestion comes back at the word's new place.
  await expect(page.locator(`${QUILL} .q-ul[data-original="recieve"]`)).toHaveCount(1);
});

test('mention chips are never underlined', async ({ page, fixture, engine }) => {
  test.skip(engine.real, 'mock-engine assertions');
  await page.goto(fixture('basic.html'));
  await page.locator('#ce').evaluate((ce) => {
    ce.innerHTML = 'Ask <span contenteditable="false">@Teh Recieve</span> about teh plan';
  });
  await page.locator('#ce').click();
  await page.keyboard.press('End');
  await page.keyboard.type('.');
  const underlines = page.locator(`${QUILL} .q-ul`);
  await expect(underlines).toHaveCount(1);
  await expect(underlines).toHaveAttribute('data-original', 'teh');
});

test.describe('double-click synonyms', () => {
  test.skip(({ engine }) => engine.real, 'mock-engine assertions');

  /** Simulate the browser's word-selecting double-click inside a textarea. */
  async function dblclickWord(page: Page, fieldSel: string, word: string) {
    await page.locator(fieldSel).evaluate((el, word) => {
      const ta = el as HTMLTextAreaElement;
      const idx = ta.value.indexOf(word);
      if (idx < 0) throw new Error(`word not found: ${word}`);
      ta.focus();
      ta.setSelectionRange(idx, idx + word.length);
      ta.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }),
      );
    }, word);
  }

  test('offers curated synonyms and applies one through the editing pipeline', async ({
    page,
    fixture,
  }) => {
    await page.goto(fixture('basic.html'));
    await typeInto(page, '#ta', 'The plan is very good.');
    await dblclickWord(page, '#ta', 'good');
    const menu = page.locator(`${QUILL} .q-syn`);
    await expect(menu).toBeVisible();
    await expect(menu.locator('.q-syn-item')).toHaveCount(6);
    await expect(menu.locator('.q-syn-item').first()).toHaveText('fine');
    // Keyboard: Escape closes without changing the field.
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator('#ta')).toHaveValue('The plan is very good.');

    // Clicking a synonym replaces exactly the word.
    await dblclickWord(page, '#ta', 'good');
    await expect(menu).toBeVisible();
    await menu.locator('.q-syn-item').first().click();
    await expect(menu).toBeHidden();
    await expect(page.locator('#ta')).toHaveValue('The plan is very fine.');
  });

  test('inflects replacements to match the clicked form and skips unknown words', async ({
    page,
    fixture,
  }) => {
    await page.goto(fixture('basic.html'));
    await typeInto(page, '#ta', 'The ideas were good.');
    await dblclickWord(page, '#ta', 'ideas');
    const menu = page.locator(`${QUILL} .q-syn`);
    await expect(menu).toBeVisible();
    // ideas -> thoughts (plural -s copied onto the base synonym "thought").
    await expect(menu.locator('.q-syn-item').first()).toHaveText('thoughts');
    await menu.locator('.q-syn-item').first().click();
    await expect(page.locator('#ta')).toHaveValue('The thoughts were good.');

    // An uncurated word never opens the menu.
    await page.locator('#ta').fill('The zorblat was odd.');
    await dblclickWord(page, '#ta', 'zorblat');
    await page.waitForTimeout(150);
    await expect(page.locator(`${QUILL} .q-syn`)).toHaveCount(0);
  });

  test('a word that moved while the menu was open is still the one replaced', async ({
    page,
    fixture,
  }) => {
    await page.goto(fixture('basic.html'));
    await typeInto(page, '#ta', 'The plan is very good.');
    const menu = page.locator(`${QUILL} .q-syn`);
    const setValue = (v: string) =>
      page.locator('#ta').evaluate((el, v) => {
        (el as HTMLTextAreaElement).value = v;
      }, v);
    await dblclickWord(page, '#ta', 'good');
    await expect(menu).toBeVisible();
    await setValue('Update: the plan is very good.');
    await menu.locator('.q-syn-item').first().click();
    await expect(page.locator('#ta')).toHaveValue('Update: the plan is very fine.');

    // Gone altogether: nothing else may be overwritten.
    await setValue('The plan is very good.');
    await dblclickWord(page, '#ta', 'good');
    await expect(menu).toBeVisible();
    await setValue('The plan is very late now.');
    await menu.locator('.q-syn-item').first().click();
    await page.waitForTimeout(200);
    await expect(page.locator('#ta')).toHaveValue('The plan is very late now.');
  });

  test("a synonym that does not fit the field's length limit changes nothing", async ({
    page,
    fixture,
  }) => {
    await page.goto(fixture('basic.html'));
    await typeInto(page, '#ta', 'An idea.');
    await page.locator('#ta').evaluate((el) => {
      (el as HTMLTextAreaElement).maxLength = 9;
    });
    await dblclickWord(page, '#ta', 'idea');
    await page.locator(`${QUILL} .q-syn-item`, { hasText: 'thought' }).first().click();
    await page.waitForTimeout(200);
    await expect(page.locator('#ta')).toHaveValue('An idea.');
  });

  test('a stale field model never opens a menu for the wrong word', async ({ page, fixture }) => {
    // A programmatic value change fires no input event, so the adapter's
    // cached text lags the live DOM. The dblclick offsets come from the
    // live selection; slicing the stale model with them used to open a
    // bogus menu for whatever happened to sit at those offsets in the OLD
    // text ("thought" here, which the thesaurus knows via "think").
    await page.goto(fixture('basic.html'));
    await typeInto(page, '#ta', 'The ideas were good.');
    await dblclickWord(page, '#ta', 'ideas');
    const menu = page.locator(`${QUILL} .q-syn`);
    await expect(menu).toBeVisible();
    await menu.locator('.q-syn-item').first().click();
    await expect(page.locator('#ta')).toHaveValue('The thoughts were good.');

    // Stale-model repro: set .value directly, select "zorblat", dblclick.
    await page.locator('#ta').evaluate((el) => {
      const ta = el as HTMLTextAreaElement;
      ta.value = 'The zorblat was odd.';
      const idx = ta.value.indexOf('zorblat');
      ta.focus();
      ta.setSelectionRange(idx, idx + 'zorblat'.length);
      ta.dispatchEvent(
        new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }),
      );
    });
    await page.waitForTimeout(150);
    // With the stale model, offsets 4..11 sliced "thought" and a menu
    // appeared; the adapter re-read must win and no menu may open.
    await expect(page.locator(`${QUILL} .q-syn`)).toHaveCount(0);
    await expect(page.locator('#ta')).toHaveValue('The zorblat was odd.');
  });
});

test('a click on a card that has just begun to close still counts, once', async ({
  page,
  fixture,
}) => {
  await page.goto(fixture('basic.html'));
  await page.click('#ta');
  await page.keyboard.insertText('I recieve letters.');
  const ul = page.locator(`${QUILL} .q-ul[data-original="recieve"]`);
  await expect(ul).toBeVisible();
  const b = (await ul.boundingBox())!;
  await page.mouse.move(b.x + 8, b.y - 5);
  await expect(page.locator(`${QUILL} .q-card.q-open`)).toBeVisible();
  // Scrolling the page closes the card; the button is still on screen while it fades.
  const open = await page.evaluate(() => {
    const card = document.querySelector('quill-root')!.shadowRoot!.querySelector('.q-card')!;
    document.dispatchEvent(new Event('scroll'));
    const accept = card.querySelector<HTMLElement>('.q-primary')!;
    const closing = !card.classList.contains('q-open');
    accept.click();
    accept.click();
    return { closing };
  });
  expect(open).toEqual({ closing: true });
  await expect(page.locator('#ta')).toHaveValue('I receive letters.');
});
