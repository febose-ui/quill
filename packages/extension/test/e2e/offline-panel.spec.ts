// The offline extension's side panel (apps/extension), opened as a page, beside a page with a half-written text.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, test, expect, type BrowserContext, type Page } from '@playwright/test';

const OFFLINE = resolve(import.meta.dirname, '../../../../apps/extension/dist');
test.skip(!existsSync(OFFLINE), 'build it first: pnpm --filter @quill/extension build');

const TEXT = 'I like teh plan.';
let context: BrowserContext;
let page: Page;
let panel: Page;
test.beforeEach(async () => {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    args: [`--disable-extensions-except=${OFFLINE}`, `--load-extension=${OFFLINE}`],
  });
  await context.route('http://127.0.0.1:9779/x', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>t</title><textarea style="width:400px;height:80px"></textarea>`,
    }),
  );
  page = await context.newPage();
  await page.goto('http://127.0.0.1:9779/x');
  await page.click('textarea');
  await page.keyboard.type(TEXT);
  await expect(page.locator('[data-quill-underline]')).toHaveCount(1);
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  panel = await context.newPage();
  await panel.goto(`chrome-extension://${new URL(worker.url()).host}/sidepanel/sidepanel.html`);
});
test.afterEach(() => context.close());

const own = () => panel.locator('#quill-text');
const chip = (text: string) => panel.locator('.quill-issue-card button', { hasText: text }).first();

test('shows and fixes text that was written before it opened', async () => {
  await expect(own()).toHaveValue(TEXT);
  await chip('the').click();
  await expect(page.locator('textarea')).toHaveValue('I like the plan.');
  await expect(own()).toHaveValue('I like the plan.');
});

test('fixes text pasted into the panel there, not in the page, and goes back to the page when emptied', async () => {
  await expect(own()).toHaveValue(TEXT);
  await own().fill('I like teh idea. We was late.');
  await panel.click('#quill-check-button');
  await chip('the').click();
  await expect(own()).toHaveValue('I like the idea. We was late.');
  await chip('were').click();
  await expect(own()).toHaveValue('I like the idea. We were late.');
  await expect(page.locator('textarea')).toHaveValue(TEXT);

  await own().fill('');
  await panel.locator('#quill-text').blur();
  await expect(own()).toHaveValue(TEXT);
});

test('follows the tab you switch to and what is typed there', async () => {
  await context.route('http://127.0.0.1:9779/y', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>y</title><textarea style="width:400px;height:80px"></textarea>`,
    }),
  );
  const other = await context.newPage();
  await other.goto('http://127.0.0.1:9779/y');
  await other.bringToFront();
  await other.click('textarea');
  await other.keyboard.type('We was late.');
  await expect(other.locator('[data-quill-underline]')).toHaveCount(1);
  await expect(own()).toHaveValue('We was late.');
  await page.bringToFront();
  await expect(own()).toHaveValue(TEXT);
  await page.click('textarea');
  await page.keyboard.type(' So teh cat.');
  await expect(own()).toHaveValue('I like teh plan. So teh cat.');
});

test('the offline popup fits a 300 px window without scrolling sideways', async () => {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup/popup.html`);
  for (const width of [300, 320, 340]) {
    await popup.setViewportSize({ width, height: 640 });
    const over = await popup.evaluate(() => {
      const wide = [...document.querySelectorAll<HTMLElement>('*')]
        .filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5)
        .map((e) => e.tagName + '.' + e.className);
      return {
        scroll: document.documentElement.scrollWidth,
        width: innerWidth,
        wide: wide.slice(0, 5),
      };
    });
    expect(over, `at ${width}px`).toEqual({ scroll: width, width, wide: [] });
  }
});
