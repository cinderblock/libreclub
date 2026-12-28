import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { lookAround } from '../../base/e2e/demo-visit';

const shot = (page: Page, name: string, fullPage = true) =>
  page.screenshot({ path: path.join(import.meta.dirname, `../../base/e2e/.run/gym/${name}.png`), fullPage });

/** Until the page is ready, a tap on a form's button would do nothing. */
async function visit(page: Page, as: string, to: string) {
  await lookAround(page, as);
  await page.goto(to);
  await page.waitForLoadState('networkidle');
}

const fits = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

const openTimes = (page: Page) => page.getByRole('button', { name: /[AP]M, \w+day/ });
/** The viewer's own, on the schedule. */
const entries = (page: Page) => page.locator('main a[href="/training"]').filter({ hasText: /^Training$/ });

test('a member asks for a time, the coach confirms it, and the member cancels', async ({ page }) => {
  test.slow();
  await visit(page, 'a member', '/schedule');
  // Already booked in the demo, among the classes.
  await expect(entries(page)).toHaveCount(1);
  // It came from a pack, so it matters until when it can be cancelled.
  await expect(entries(page).locator('..')).toContainText(/Cancel by|left\sto\scancel/);
  await shot(page, 'training-schedule');
  await page.getByRole('link', { name: 'Book training' }).click();
  await expect(page.getByRole('heading', { name: 'Training', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: /^Riley Okafor/ })).toBeVisible();
  await page.getByRole('link', { name: 'See times with Casey Lind' }).click();
  await expect(page.getByRole('heading', { name: /^Open times with/ })).toBeInViewport();
  await page.waitForLoadState('networkidle');
  await fits(page);
  const time = openTimes(page).last();
  const label = (await time.getAttribute('aria-label'))!;
  // Theirs from the demo came from the pack too.
  await expect(page.locator('[data-packs]')).toHaveText(/^5 one-on-ones: 4 of 5 training sessions left, good through/);
  await time.click();
  await expect(
    page.getByText(/^Holds one from your pack: 5 one-on-ones.* Once confirmed, cancel at least 24 hours ahead/),
  ).toBeVisible();
  await page.getByText('2', { exact: true }).click();
  await page.getByLabel('What do you want to work on?').fill('Handstands');
  await shot(page, 'training-ask');
  await page.getByRole('button', { name: 'Ask for this time' }).click();
  await expect(page.getByRole('status')).toContainText('The time is held for you');
  await expect(page.getByRole('status')).toBeInViewport();
  await expect(page.locator('[data-packs]')).toContainText('3 of 5');
  await expect(page.getByRole('button', { name: label })).toHaveCount(0);
  await expect(page.getByRole('region', { name: /^Casey Lind/ })).toContainText('Not confirmed yet');
  await shot(page, 'training-asked');

  await visit(page, 'a coach', '/manage/training');
  await fits(page);
  await shot(page, 'training-manage');
  // The one from the demo, and this one.
  await expect(page.getByRole('link', { name: 'Training (2)' })).toBeVisible();
  const other = page.getByRole('region', { name: /^Diego Santos/ });
  await other.getByRole('button', { name: /^Decline/ }).click();
  await other.getByRole('button', { name: 'Yes, decline' }).click();
  await expect(other).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Training (1)' })).toBeVisible();
  const request = page.getByRole('region', { name: /^Morgan Reyes/ });
  await expect(request).toContainText(/2\speople/);
  await expect(request).toContainText('Handstands');
  await expect(request).toContainText('From their pack: 5 one-on-ones');
  await request.getByRole('button', { name: /^Confirm/ }).click();
  await expect(request.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
  await expect(request.getByRole('button', { name: /^Cancel/ })).toBeVisible();

  await visit(page, 'a member', '/training');
  const mine = page.getByRole('region', { name: /^Casey Lind/ });
  await expect(mine).toBeVisible();
  await expect(mine).not.toContainText('Not confirmed');
  await mine.getByRole('button', { name: /^Cancel/ }).click();
  await mine.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(mine).toHaveCount(0);
});

test('a time that goes straight in shows up on the calendar', async ({ browser, baseURL }) => {
  const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } };
  const page = await (await browser.newContext({ baseURL, ...desktop })).newPage();
  await visit(page, 'a member', '/training?with=demo-owner');
  await openTimes(page).first().click();
  // Only one person fits, so there's nothing to choose.
  await expect(page.getByText('How many people?')).toHaveCount(0);
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('You’re booked');
  await page.goto('/schedule');
  await expect(entries(page)).toHaveCount(2);
  await shot(page, 'training-calendar', false);
  await page.goto('/me');
  await expect(entries(page)).toHaveCount(2);
  await expect(page.getByText('My training is confirmed, declined, or cancelled')).toBeVisible();
});

test('the owner can require a pack for training, and staff see who has one', async ({ page }) => {
  test.slow();
  const rule = page.getByLabel('Members need a pack to book training sessions');
  const switchTo = async (on: boolean) => {
    await visit(page, 'the owner', '/manage/packs');
    await rule.click();
    await expect(rule).toBeChecked({ checked: on });
    await page.waitForLoadState('networkidle');
    await page.reload();
    await expect(rule).toBeChecked({ checked: on });
  };
  await switchTo(true);
  await fits(page);
  await shot(page, 'packs-owner');
  await visit(page, 'a coach', '/manage/members');
  await expect(page.getByRole('link', { name: 'Packs', exact: true })).toHaveCount(0);
  expect((await page.request.get('/manage/packs')).status()).toBe(403);
  await expect(page.getByText(/^10-pack: 3 of 10 classes left/)).toBeVisible();
  await shot(page, 'packs-members');
  // Used, so it can be changed but not removed.
  await page.getByRole('button', { name: 'Edit 5 one-on-ones for Morgan Reyes' }).click();
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0);
  const day = page.getByLabel('Good through');
  const before = await day.inputValue();
  const change = async (to: string) => {
    await day.fill(to);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(day).toHaveCount(0);
  };
  await change('2020-01-05');
  await page.getByRole('button', { name: 'Show finished packs for Morgan Reyes' }).click();
  await expect(page.getByText(/good through January\s5,\s2020/)).toBeVisible();

  await visit(page, 'a member', '/training');
  await expect(page.getByText('You need a pack to book training. Ask the club for one.')).toBeVisible();
  await expect(page.getByRole('link', { name: /^See times/ })).toHaveCount(0);

  await visit(page, 'a coach', '/manage/members');
  await page.getByRole('button', { name: 'Show finished packs for Morgan Reyes' }).click();
  await page.getByRole('button', { name: 'Edit 5 one-on-ones for Morgan Reyes' }).click();
  await change(before);
  await switchTo(false);
});

test('a coach sets hours, days off, and how they train', async ({ page }) => {
  await visit(page, 'a coach', '/manage/training');
  await page.getByText('Sat', { exact: true }).click();
  await page.getByLabel('From').fill('12:00');
  await page.getByLabel('Until').fill('11:00');
  await page.getByRole('button', { name: 'Add hours' }).click();
  await expect(page.getByRole('alert')).toHaveText('The end has to be after the start.');
  await page.getByLabel('Until').fill('14:00');
  await page.getByRole('button', { name: 'Add hours' }).click();
  const remove = page.getByRole('button', { name: /^Remove Saturday/ });
  await expect(remove).toBeVisible();
  await expect(page.getByLabel('From')).toHaveValue('');
  await remove.click();
  await page.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(remove).toHaveCount(0);

  await page.getByLabel('Day', { exact: true }).fill(`${new Date().getFullYear() + 1}-07-04`);
  await page.getByRole('button', { name: 'Add day off' }).click();
  const dayOff = page.getByRole('button', { name: /^Remove .*July 4/ });
  await dayOff.click();
  await page.getByRole('button', { name: 'Yes, remove' }).click();
  await expect(dayOff).toHaveCount(0);

  await page.getByText(/^90\smin$/).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: /^90\smin$/ })).toBeChecked();

  await lookAround(page, 'a member');
  expect((await page.request.get('/manage/training')).status()).toBe(403);
  // The owner sees who trains with whom.
  await visit(page, 'the owner', '/manage/training');
  await expect(page.getByRole('heading', { name: 'Training with other coaches' })).toBeVisible();
  await expect(page.getByRole('region', { name: /^Finn Murphy/ })).toContainText(/Casey\sLind with Finn\sMurphy/);
  await shot(page, 'training-owner');
});
