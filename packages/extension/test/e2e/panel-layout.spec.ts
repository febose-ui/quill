// The side panel can be dragged from very narrow to wide; no label may be cut off or run out of its control.
import { test, expect } from './harness';

test('button labels fit and scores sit beside their names at every panel width', async ({
  page,
  ext,
  fixture,
  context,
}) => {
  await ext.setSettings({
    snippets: [{ id: 'a', name: 'Sign-off', text: 'Best', shortcut: 'sig' }],
  } as never);
  await page.goto(fixture('basic.html'));
  await page.click('#ta');
  await page.keyboard.insertText(
    'I recieve teh letters in order to utilize them very good. We went home.',
  );
  const p = await context.newPage();
  await p.goto(ext.url(`sidepanel.html?tabId=${await ext.tabIdOf(page)}`));
  await expect(p.getByTestId('fix-all')).toBeVisible();
  await expect(p.getByTestId('category-scores')).toBeVisible();
  for (const tab of ['Suggestions', 'Insights']) {
    await p.getByRole('tab', { name: tab }).click();
    for (const width of [300, 320, 360, 380, 420, 520]) {
      await p.setViewportSize({ width, height: 900 });
      const bad = await p.evaluate(() => {
        const out: string[] = [];
        for (const b of document.querySelectorAll<HTMLElement>('button')) {
          if (!b.checkVisibility() || b.closest('[inert]')) continue;
          const box = b.getBoundingClientRect();
          const r = document.createRange();
          r.selectNodeContents(b);
          const t = r.getBoundingClientRect();
          if (
            t.top < box.top - 1 ||
            t.bottom > box.bottom + 1 ||
            t.left < box.left - 1 ||
            t.right > box.right + 1
          )
            out.push(`cut off: ${b.textContent}`);
          if (box.right > innerWidth + 1) out.push(`outside the panel: ${b.textContent}`);
        }
        if (document.documentElement.scrollWidth > innerWidth)
          out.push('the panel scrolls sideways');
        for (const c of document.querySelectorAll('.sp-perf-cell')) {
          const [name, value] = ['.sp-perf-label', '.sp-perf-value'].map((s) =>
            c.querySelector(s)!.getBoundingClientRect(),
          );
          if (Math.abs(name!.top + name!.height / 2 - value!.top - value!.height / 2) > 3)
            out.push(`score not beside its name: ${c.textContent}`);
        }
        return out;
      });
      expect(bad, `${tab} at ${width}px`).toEqual([]);
    }
  }
});

test('the popup fits a 300 px window without scrolling sideways', async ({ page, ext }) => {
  await page.goto(ext.url('popup.html'));
  for (const width of [300, 320, 340]) {
    await page.setViewportSize({ width, height: 640 });
    const over = await page.evaluate(() => {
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
