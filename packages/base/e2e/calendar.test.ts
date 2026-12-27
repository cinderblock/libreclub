import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { lookAround } from './demo-visit';

test('on a wide screen the schedule is a calendar that keeps going, and the browser remembers a switch to a list', async ({
  browser,
  baseURL,
}) => {
  test.slow();
  // Not the phone that the other tests use.
  const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } };
  const context = await browser.newContext({ baseURL, ...desktop });
  const page = await context.newPage();
  await lookAround(page, 'a member');
  await page.goto('/schedule?weeks=4');
  await page.waitForLoadState('networkidle');
  const days = page.locator('section[data-when]');
  // Seven days side by side, from a Monday, whichever day the member's own week starts on.
  await expect(days.first()).toContainText('Monday');
  const tops = await days.evaluateAll(all => all.slice(0, 8).map(day => day.getBoundingClientRect().top));
  expect(new Set(tops.slice(0, 7)).size).toBe(1);
  expect(tops[7]).toBeGreaterThan(tops[0]!);
  await expect(page.locator('[aria-current=date]')).toHaveCount(1);
  // The member's next week covers seven days, on as many rows as that takes, and says what's left on each.
  const first = (await page.locator('[data-week]').nth(1).getAttribute('data-week'))!;
  const pieces = await page
    .locator(`[data-bar="${first}"]`)
    .evaluateAll(all => all.map(bar => ({ width: bar.getBoundingClientRect().width, text: bar.textContent })));
  const column = await days.first().evaluate(day => day.getBoundingClientRect().width + 8);
  expect(Math.round(pieces.reduce((sum, { width }) => sum + (width + 8) / column, 0))).toBe(7);
  for (const { text } of pieces) expect(text).toContain('of 3 classes left');
  await expect(page.locator('[data-week]').first()).toBeHidden();
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-top.png') });
  // Partway into a row, where its bars and day names stay in view.
  await page
    .locator('[data-row]')
    .nth(1)
    .evaluate(row => scrollTo(0, row.getBoundingClientRect().top + scrollY + 220));
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-scrolled.png') });

  // Whatever starts at the same time is side by side, all week, and later things are further down.
  const starts = () =>
    page
      .locator('[data-row]')
      .nth(2)
      .locator('.mantine-Card-root')
      .evaluateAll(all =>
        all.map(card => ({
          time: /\d+:\d+(?=\s–)/.exec(card.textContent)![0],
          top: Math.round(card.getBoundingClientRect().top),
        })),
      );
  const byTime = Map.groupBy(await starts(), ({ time }) => time);
  expect(byTime.size).toBeGreaterThan(3);
  for (const same of byTime.values()) expect(new Set(same.map(({ top }) => top)).size).toBe(1);
  expect(new Set([...byTime.values()].map(same => same[0]!.top)).size).toBe(byTime.size);
  // Day names and cards fill their column.
  const widths = await page
    .locator('[data-row]')
    .nth(2)
    .locator('section[data-when], section[data-when] h3, .mantine-Card-root')
    .evaluateAll(all => all.map(part => Math.round(part.getBoundingClientRect().width)));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  // The compact one closes the gaps.
  const tall = () =>
    page
      .locator('[data-row]')
      .nth(2)
      .evaluate(row => row.getBoundingClientRect().height);
  const aligned = await tall();
  const views = page.getByRole('radiogroup', { name: 'View' });
  await views.getByText('Compact').click();
  await expect.poll(tall).toBeLessThan(aligned);
  await page.reload();
  expect(await tall()).toBeLessThan(aligned);
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-compact.png') });
  await page.waitForLoadState('networkidle');
  await views.getByText('Calendar').click();
  await expect.poll(tall).toBe(aligned);

  // It goes past what can be booked.
  await expect(async () => {
    await page.mouse.wheel(0, 3000);
    await expect(page.getByText(/^Booking opens\s/).first()).toBeVisible({ timeout: 500 });
    expect(await days.count()).toBeGreaterThan(8 * 7);
  }).toPass();
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-later.png') });

  // Where the bars stop, another says why.
  await expect(page.locator('[data-stop][data-starts]')).toHaveCount(1);
  const stop = page.locator('[data-stop]').last();
  await expect(stop).toHaveText(/^Paid through \w+\s\d+\. Renew to book after that\.$/);
  await page.locator('[data-stop][data-starts]').evaluate(bar => {
    scrollTo(0, bar.getBoundingClientRect().top + scrollY - 200);
  });
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-stops.png') });

  // Without a connection, what's already there stays.
  await page.route(
    url => url.pathname.endsWith('.data'),
    route => route.abort(),
  );
  await expect(async () => {
    await page.mouse.wheel(0, 6000);
    await expect(page.getByText('Couldn’t load more weeks. Spots may be out of date.')).toBeVisible({ timeout: 500 });
  }).toPass();
  expect(await days.count()).toBeGreaterThan(8 * 7);
  await page.unrouteAll();
  const before = await days.count();
  await page.getByRole('link', { name: 'Try again' }).click();
  await expect.poll(() => days.count()).toBeGreaterThan(before);

  await page.goto('/schedule');
  await page.waitForLoadState('networkidle');
  await page.getByRole('radiogroup', { name: 'View' }).getByText('List').click();
  const wide = () => days.last().evaluate(day => day.parentElement!.getBoundingClientRect().width);
  await expect.poll(wide).toBeLessThan(800);
  await page.reload();
  expect(await wide()).toBeLessThan(800);
  await shot(page, 'demo-list-wide');
  await page.setViewportSize({ width: 1152, height: 800 });
  await page.waitForLoadState('networkidle');
  await page.getByRole('radiogroup', { name: 'View' }).getByText('Calendar').click();
  await expect.poll(wide).toBeGreaterThan(900);
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/demo/demo-calendar-narrow.png') });
  await context.close();
});

/** Every card's height, to show that nothing moved. */
const heights = (days: Locator) =>
  days
    .locator('.mantine-Card-root')
    .evaluateAll(all => all.map(card => Math.round(card.getBoundingClientRect().height)));

test('in the calendar, booking changes icons and moves nothing', async ({ browser, baseURL }) => {
  test.slow();
  const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1440, height: 900 } };
  for (const width of [1440, 1152]) {
    const context = await browser.newContext({ baseURL, ...desktop, viewport: { width, height: 900 } });
    const page = await context.newPage();
    await lookAround(page, 'a member');
    await page.goto('/schedule?weeks=4');
    await page.waitForLoadState('networkidle');
    const week = await page.locator('[data-week]').nth(2).getAttribute('data-week');
    const inIt = page.locator(`[data-counts-in="${week}"]`);
    const open = inIt.getByRole('button', { name: /^Book:/ });
    const before = await heights(inIt);
    for (const booked of [1, 2, 3]) {
      await open.first().click();
      await expect(inIt.getByText('You’re booked', { exact: true })).toHaveCount(booked);
      expect(await heights(inIt)).toEqual(before);
      await page.waitForLoadState('networkidle');
    }
    // With none left, the others stay where they are, but do nothing, and only show when pointed at.
    const none = inIt.getByRole('button', { name: /^Weekly limit reached:/ }).first();
    await expect(none).toHaveAttribute('aria-disabled', 'true');
    await expect(none).toHaveCSS('opacity', '0');
    await none.hover();
    await expect(none).toHaveCSS('opacity', '1');
    await expect(none.locator('+ span')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(import.meta.dirname, `.run/demo/demo-calendar-used-${width}.png`) });
    await none.click({ force: true });
    expect(await heights(inIt)).toEqual(before);
    const cancel = inIt.getByRole('button', { name: /^Cancel:/ });
    for (const booked of [2, 1, 0]) {
      await cancel.first().click();
      await expect(inIt.getByText('You’re booked', { exact: true })).toHaveCount(booked);
      expect(await heights(inIt)).toEqual(before);
      await page.waitForLoadState('networkidle');
    }
    await context.close();
  }
});
