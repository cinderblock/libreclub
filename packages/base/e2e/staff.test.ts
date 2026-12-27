import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const shot = (page: Page, name: string, fullPage = true) =>
  page.screenshot({ path: path.join(import.meta.dirname, `.run/demo/${name}.png`), fullPage });

async function lookAround(page: Page, as: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `Look around as ${as}` }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
}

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
    await expect(page.getByText(/^\d+ of \d+ booked/).first()).toBeVisible();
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
