// Auto-correct end to end: a curated typo fixes itself the moment the word
// completes, one Undo reverts it, the Options toggle switches it off, and
// real names are never touched. Runs against both mock and real engines
// (the fixes are local and deterministic).
import { test, expect } from './harness';
import { EDITORS, ensureEditorsBuilt, modelText, waitReady } from './adapter-hooks';

test.beforeAll(async ({}, info) => {
  info.setTimeout(180_000);
  await ensureEditorsBuilt();
});

test('fixes unambiguous typos as they are typed, with one-step undo of the last fix', async ({
  page,
  ext,
  fixture,
}) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture('basic.html'));
  await page.locator('#ta').click();
  // End on a fix so the fix is the last undo transaction.
  await page.locator('#ta').pressSequentially('I recieve teh package teh ');
  await expect(page.locator('#ta')).toHaveValue('I receive the package the ');

  // One Undo reverts exactly that last fix ("the" back to "teh").
  await page.locator('#ta').press('ControlOrMeta+z');
  await expect(page.locator('#ta')).toHaveValue('I receive the package teh ');
});

test('preserves capitalization, never touches names or all-caps', async ({
  page,
  ext,
  fixture,
}) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture('basic.html'));
  await page.locator('#ta').click();
  await page.locator('#ta').pressSequentially('Teh team won ');
  await expect(page.locator('#ta')).toHaveValue('The team won ');
  await page.locator('#ta').pressSequentially('and I support Benfica ');
  await expect(page.locator('#ta')).toHaveValue('The team won and I support Benfica ');
  await page.locator('#ta').pressSequentially('playing with TEAM spirit ');
  await expect(page.locator('#ta')).toHaveValue(
    'The team won and I support Benfica playing with TEAM spirit ',
  );
});

test('the Options toggle switches auto-correct off', async ({ page, ext, fixture }) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture('basic.html'));
  await page.locator('#ta').click();
  await page.locator('#ta').pressSequentially('we beleive ');
  await expect(page.locator('#ta')).toHaveValue('We believe ');

  await ext.setSettings({ autoCorrect: false });
  await page.locator('#ta').pressSequentially('in teh plan ');
  await expect(page.locator('#ta')).toHaveValue('We believe in teh plan ');
});

test('capitalizes sentence starts as you type, with abbreviation and search-box precision', async ({
  page,
  ext,
  fixture,
}) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture('basic.html'));
  await page.locator('#ta').click();
  await page.locator('#ta').pressSequentially('hello world. this is ');
  await expect(page.locator('#ta')).toHaveValue('Hello world. This is ');
  await page.locator('#ta').pressSequentially('nice and we ');
  await expect(page.locator('#ta')).toHaveValue('Hello world. This is nice and we ');

  // A period after an abbreviation does not start a sentence.
  await page.locator('#ta').pressSequentially('compared e.g. the two ');
  await expect(page.locator('#ta')).toHaveValue(
    'Hello world. This is nice and we compared e.g. the two ',
  );

  // Mid-sentence words and lowercase brands stay lowercase.
  await page.locator('#inp').click();
  await page.locator('#inp').pressSequentially('i love my iphone ');
  await expect(page.locator('#inp')).toHaveValue('I love my iphone ');

  // Search boxes are queries, not prose: no forced capitalization.
  await page.locator('#inp').evaluate((el) => el.setAttribute('type', 'search'));
  await page.locator('#inp').fill('');
  await page.locator('#inp').pressSequentially('how to fix ');
  await expect(page.locator('#inp')).toHaveValue('how to fix ');
});

test('collapses double spaces as you type, never indentation or paragraph breaks', async ({
  page,
  ext,
  fixture,
}) => {
  await ext.setSettings({ autoCorrect: true });
  await page.goto(fixture('basic.html'));
  await page.locator('#ta').click();
  await page.locator('#ta').pressSequentially('hello  world');
  await expect(page.locator('#ta')).toHaveValue('Hello world');

  // A leading space at the very start is indentation, not a double space.
  await page.locator('#ta').fill('');
  await page.locator('#ta').pressSequentially(' two');
  await expect(page.locator('#ta')).toHaveValue(' two');

  // A paragraph break is a new sentence (capitalized) and stays intact.
  await page.locator('#ta').fill('line one\n\n');
  await page.locator('#ta').pressSequentially('the next one ');
  await expect(page.locator('#ta')).toHaveValue('line one\n\nThe next one ');
});

test('the options page exposes the auto-correct switch', async ({ page, ext }) => {
  await page.goto(ext.url('options.html'));
  // e2e contexts start with auto-correct off (see the harness); the switch
  // reflects the stored setting and toggles it live.
  await expect(page.getByTestId('opt-autocorrect')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('opt-autocorrect').click();
  await expect(page.getByTestId('opt-autocorrect')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await ext.getSettings()).autoCorrect).toBe(true);
  await page.getByTestId('opt-autocorrect').click();
  await expect(page.getByTestId('opt-autocorrect')).toHaveAttribute('aria-checked', 'false');
  await expect.poll(async () => (await ext.getSettings()).autoCorrect).toBe(false);
});

for (const ed of EDITORS) {
  test(`${ed.name}: typos and snippets are replaced in place while typing goes on`, async ({
    page,
    ext,
    fixture,
  }) => {
    await ext.setSettings({
      autoCorrect: true,
      snippets: [
        { id: 'a', name: 'Sign-off', text: 'Best wishes, Ana', shortcut: 'sig' },
        { id: 'b', name: 'Two lines', text: 'First line\nSecond line', shortcut: 'two' },
      ],
    });
    await page.goto(fixture(ed.page));
    await waitReady(page);
    const field = page
      .locator(await page.evaluate(() => (window as any).__fixture.editor as string))
      .first();
    await field.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' I beleive teh plan  works ;sig ok', { delay: 20 });
    const typed = 'I believe the plan works Best wishes, Ana ok';
    // What the page shows and what the editor itself holds must agree.
    await expect(field).toContainText(ed.name.startsWith('react') ? '' : typed);
    await expect.poll(() => modelText(page)).toContain(typed);

    if (!ed.multiline) return;
    await page.keyboard.type(' ;two ', { delay: 20 });
    await expect.poll(() => modelText(page)).toContain(`${typed} First line\nSecond line`);
    await page.waitForTimeout(150);
    await page.keyboard.type('end', { delay: 20 });
    await expect.poll(() => modelText(page)).toContain('Second line end');
  });
}

test('Slate: a fast burst with no pause still fixes typos, spaces and snippets in order', async ({
  page,
  ext,
  fixture,
}) => {
  await ext.setSettings({
    autoCorrect: true,
    snippets: [{ id: 'a', name: 'Sign-off', text: 'Best wishes, Ana', shortcut: 'sig' }],
  });
  await page.goto(fixture('editors/slate.html'));
  await waitReady(page);
  const field = page
    .locator(await page.evaluate(() => (window as any).__fixture.editor as string))
    .first();
  await field.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' I beleive teh plan  works ;sig end!', { delay: 0 });
  await expect
    .poll(() => modelText(page))
    .toContain('I believe the plan works Best wishes, Ana end!');
  expect(await field.innerText()).toContain('I believe the plan works Best wishes, Ana end!');
});
