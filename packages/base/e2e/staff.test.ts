import { expect, test } from '@playwright/test';
import { lookAround, shot } from './demo-visit';

test('staff look back at earlier weeks, and members can’t', async ({ browser, baseURL }) => {
  test.slow();
  for (const size of ['wide', 'phone']) {
    const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } };
    const context = await browser.newContext({ baseURL, ...(size === 'wide' ? desktop : {}) });
    const page = await context.newPage();
    await lookAround(page, 'a coach');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { name: 'Last week' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Earlier weeks' }).click();
    // The newest of the weeks that were added, with the rest above it.
    await expect(page.getByRole('heading', { name: 'Last week' })).toBeInViewport();
    await expect(page.locator('[data-row]').first()).not.toBeInViewport();
    const past = page.locator('.mantine-Card-root').filter({ hasText: /\d+ of \d+ booked, \d+ came/ });
    await expect(past.first()).toBeVisible();
    await shot(page, `look-back-${size}`, false);
    await lookAround(page, 'a member');
    await page.goto('/schedule?back=4');
    await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Last week' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Earlier weeks' })).toHaveCount(0);
    await context.close();
  }
});

test('the owner sees which classes are full and which are quiet, and coaches can’t', async ({ page }) => {
  await lookAround(page, 'the owner');
  await page.goto('/manage/insights');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'Worth a look' })).toBeVisible();
  await expect(page.getByText('More want in').first()).toBeVisible();
  await expect(page.getByText('Mostly empty').first()).toBeVisible();
  await expect(page.getByRole('row', { name: /Casey Lind/ })).toBeVisible();
  // Nothing reaches past a phone's edge.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, 'insights');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByText('4 weeks', { exact: true }).click();
  await expect(page).toHaveURL(/weeks=4/);
  await expect(page.getByRole('listitem', { name: /booked$/ })).toHaveCount(4);
  await shot(page, 'insights-wide-dark');
  await lookAround(page, 'a coach');
  expect((await page.request.get('/manage/insights')).status()).toBe(403);
});

test('a coach checks people in, and can take it back', async ({ page }) => {
  await lookAround(page, 'a coach');
  await page.goto('/schedule?back=1');
  const past = page.locator('.mantine-Card-root').filter({ hasText: /\d+ came/ });
  await page.goto((await past.first().getByRole('link').first().getAttribute('href'))!);
  await page.waitForLoadState('networkidle');
  const count = page.getByRole('heading', { name: /^Who’s here\?/ });
  const before = await count.innerText();
  const box = page.getByRole('checkbox', { checked: true }).first();
  const name = await box.evaluate((input: HTMLInputElement) => input.labels![0]!.textContent);
  const person = page.getByRole('checkbox', { name: name! });
  await person.click();
  await expect(person).not.toBeChecked();
  await expect(count).not.toHaveText(before);
  await shot(page, 'check-in');
  await person.click();
  await expect(count).toHaveText(before);
});

test('a coach adds people to a full class ahead of time, and can take them off', async ({ page }) => {
  await lookAround(page, 'a coach');
  await page.waitForLoadState('networkidle');
  // Days away, so that check-in hasn't started.
  const full = page.locator('.mantine-Card-root').filter({ hasText: /waiting|Full/i });
  await page.goto((await full.last().getByRole('link').first().getAttribute('href'))!);
  await page.waitForLoadState('networkidle');
  const count = page.getByRole('heading', { name: /^Booked \(\d+\)$/ });
  const booked = async () => Number(/\d+/.exec(await count.innerText())![0]);
  const before = await booked();
  await page.getByRole('combobox', { name: 'Add someone' }).click();
  // Not Morgan, because the calendar's tests count what Morgan has left in the week.
  const option = page.getByRole('option').filter({ hasNotText: 'Morgan' }).first();
  const friend = await option.innerText();
  await option.click();
  const news = (name: string, verb: string) => page.getByText(verb.replace('_', name.replace(' ', '\u00a0'))).first();
  const undo = page.getByRole('button', { name: 'Undo' });
  await expect(news(friend, 'Added _.')).toBeVisible();
  await expect(count).toHaveText(`Booked (${before + 1})`);
  await undo.click();
  await expect(news(friend, 'Took _ off.')).toBeVisible();
  await expect(count).toHaveText(`Booked (${before})`);
  await undo.click();
  await expect(news(friend, '_ is booked again.')).toBeVisible();
  await expect(count).toHaveText(`Booked (${before + 1})`);

  await page.getByRole('button', { name: 'Add a visitor' }).click();
  await page.getByLabel('Visitor’s name').fill('Sam Visitor');
  await page.getByLabel('Their email (optional)').fill('sam@nowhere');
  await page.getByRole('button', { name: 'Add visitor' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.');
  await expect(page.getByLabel('Visitor’s name')).toHaveValue('Sam Visitor');
  await shot(page, 'add-visitor');
  await page.getByLabel('Their email (optional)').fill('');
  await page.getByRole('button', { name: 'Add visitor' }).click();
  await expect(page.getByText(/^Added Sam\sVisitor\./)).toBeVisible();
  await expect(count).toHaveText(`Booked (${before + 2})`);
  await expect(page.getByLabel('Visitor’s name')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, 'add-ahead');

  const yes = page.getByRole('button', { name: 'Yes, take off' });
  for (const name of [friend, 'Sam Visitor']) {
    await page.getByRole('button', { name: `Take ${name} off` }).click();
    await yes.click();
    await expect(news(name, 'Took _ off.')).toBeVisible();
  }
  await expect(count).toHaveText(`Booked (${before})`);
  // A slip of the finger, on someone who booked by themselves.
  const booked1 = page.getByRole('button', { name: /^Take (?!Morgan).* off$/ }).first();
  const slip = /^Take (.*) off$/.exec((await booked1.getAttribute('aria-label'))!)![1]!;
  await booked1.click();
  await shot(page, 'take-off');
  // They move before the server has answered, and nothing else can be changed until it has.
  let answer = () => {};
  const held = new Promise<void>(resolve => (answer = resolve));
  await page.route('**/sessions/*.data*', async route => {
    if (route.request().method() === 'POST') await held;
    await route.continue();
  });
  await yes.click();
  await expect(page.getByRole('heading', { name: 'Taken off (3)' })).toBeVisible();
  await expect(page.getByRole('button', { name: `Put ${friend} back` })).toBeDisabled();
  answer();
  await expect(news(slip, 'Took _ off.')).toBeVisible();
  await shot(page, 'taken-off');
  await page.getByRole('button', { name: `Put ${slip} back` }).click();
  await expect(page.getByRole('heading', { name: 'Taken off (2)' })).toBeVisible();
  await expect(page.getByRole('button', { name: `Take ${slip} off` })).toBeVisible();
  // The visitor can be picked by name now, and staff can make them a member.
  await page.getByRole('combobox', { name: 'Add someone' }).fill('Sam V');
  await expect(page.getByRole('option', { name: 'Sam Visitor (visitor)' })).toBeVisible();
  await page.goto('/manage/members');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading', { name: 'Visitors' })).toBeVisible();
  await page.getByRole('button', { name: 'Add email for Sam Visitor' }).click();
  await shot(page, 'visitors');
  await page.getByLabel(/^Email for Sam/).fill('sam@example.com');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('sam@example.com')).toBeVisible();
  await page.getByRole('button', { name: 'Edit membership for Sam Visitor' }).click();
  await page.getByText('Unlimited', { exact: true }).last().click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Visitors' })).toHaveCount(0);

  // One who only came once.
  await page.goBack();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Add a visitor' }).click();
  await page.getByLabel('Visitor’s name').fill('Kim Once');
  await page.getByRole('button', { name: 'Add visitor' }).click();
  await expect(page.getByText(/^Added Kim\sOnce\./)).toBeVisible();
  const session = page.url();
  await page.goto('/manage/members');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Remove Kim Once' }).click();
  await page.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(page.getByRole('alert')).toContainText('Take them off it');
  await shot(page, 'remove-visitor');
  await page.goto(session);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Take Kim Once off' }).click();
  await yes.click();
  await expect(page.getByRole('button', { name: 'Put Kim Once back' })).toBeVisible();
  await page.goto('/manage/members');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Remove Kim Once' }).click();
  await page.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(page.getByText('Kim Once')).toHaveCount(0);
});

test('a coach checks in someone who didn’t book, and can take it back', async ({ page }) => {
  await lookAround(page, 'a coach');
  await page.goto('/schedule?back=1');
  const past = page.locator('.mantine-Card-root').filter({ hasText: /\d+ came/ });
  await page.goto((await past.first().getByRole('link').first().getAttribute('href'))!);
  await page.waitForLoadState('networkidle');
  await page.getByRole('combobox', { name: 'Someone who didn’t book' }).fill('Morgan');
  await page.getByRole('option', { name: 'Morgan Reyes' }).click();
  await expect(page.getByText(/^Checked in Morgan\sReyes\./)).toBeVisible();
  const person = page.getByRole('checkbox', { name: /^Morgan\sReyes \(didn’t book\)$/ });
  await expect(person).toBeChecked();
  await shot(page, 'walk-in');
  await person.click();
  await expect(person).toHaveCount(0);
  await expect(page.getByText(/^Checked in/)).toHaveCount(0);
});
