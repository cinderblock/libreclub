import path from 'node:path';
import { expect, test } from '@playwright/test';

test('a stranger reads the home page, then finds a session to book', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Climb with friends' })).toBeVisible();
  for (const name of ['About', 'How it works', 'Coming up', 'Prices', 'Photos', 'Visit'])
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  await expect(page.getByRole('link', { name: '(555) 555-0100' })).toHaveAttribute('href', 'tel:5555550100');
  // The page is a file made when the site was built, and only the schedule is fetched.
  const html = await (await request.get('/')).text();
  expect(html).toContain('Climb with friends');
  expect(html).not.toContain('Evening Wall');
  await expect(page.getByRole('link', { name: 'Evening Wall' })).toHaveCount(3);
  // It says whose site it isn't, and stays out of search results.
  await expect(page.getByText('This is an unofficial demo, not the real Example Climbing website.')).toBeVisible();
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, nofollow');
  const button = page.getByRole('link', { name: 'Find a climb' });
  const [text, fill] = await button.evaluate(link => {
    const { color, backgroundColor } = getComputedStyle(link);
    return [color, backgroundColor];
  });
  expect(text).not.toBe(fill);
  // Nobody signed in, so nobody's name.
  await expect(page.locator('body')).not.toContainText('Casey');

  const photo = page.getByRole('img', { name: 'The hall', exact: true });
  await photo.scrollIntoViewIfNeeded();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  // A photo made in several sizes: the browser picks a modern format, no bigger than it needs.
  const wall = page.getByRole('img', { name: 'The wall' });
  await wall.scrollIntoViewIfNeeded();
  await expect.poll(() => wall.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  const file = await request.get(await wall.evaluate((img: HTMLImageElement) => img.currentSrc));
  expect(file.headers()['content-type']).toBe('image/avif');
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const cover = page.locator('section').first();
    expect(await cover.locator('img').boundingBox()).toEqual(await cover.boundingBox());
    await page.screenshot({ path: path.join(import.meta.dirname, `.run/site/home-${width}.png`), fullPage: true });
  }

  // On a wide screen, a photo sits beside its text.
  const about = page.getByRole('heading', { level: 2, name: 'About' });
  const [words, beside] = await Promise.all([about.boundingBox(), photo.boundingBox()]);
  expect(beside!.x).toBeGreaterThan(words!.x + words!.width);
  expect(beside!.y).toBeLessThan(words!.y + words!.height);

  // Once its scripts have loaded, a link fetches the next page's data instead of the page.
  await page.waitForLoadState('networkidle');
  await page.getByRole('link', { name: 'Evening Wall' }).last().click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsessions%2F\d+$/);
  await page.getByRole('button', { name: 'Look around as a member' }).click();
  await expect(page.getByRole('heading', { name: 'Evening Wall' })).toBeVisible();
  await expect(page.getByText('This is an unofficial demo')).toBeVisible();
  await page.getByRole('link', { name: 'Example Climbing', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Climb with friends' })).toBeVisible();
  expect((await request.get('/schedule', { maxRedirects: 0 })).status()).toBe(302);
});

test('the home page still works when the schedule doesn’t load', async ({ page }) => {
  await page.route('**/upcoming', route => route.abort());
  await page.goto('/');
  await expect(page.getByText('The upcoming climbs couldn’t load. See the full schedule below.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'See the full schedule' })).toBeVisible();
});

test('a day that never has anything is a narrow strip, until someone widens it', async ({ browser, baseURL }) => {
  const desktop = { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1152, height: 900 } };
  const context = await browser.newContext({ baseURL, ...desktop });
  const page = await context.newPage();
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Look around as a member' }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  await page.goto('/schedule?weeks=8');
  await page.waitForLoadState('networkidle');
  const widths = () =>
    page
      .locator('[data-row]')
      .nth(1)
      .locator('section[data-when]')
      .evaluateAll(days => days.map(day => Math.round(day.getBoundingClientRect().width)));
  const same = async () => {
    const all = await widths();
    return Math.max(...all) - Math.min(...all) <= 1;
  };
  expect((await widths())[6]).toBe(56);
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/site/closed-day.png') });
  await page.getByRole('button', { name: 'Widen Sunday' }).click();
  await expect.poll(same).toBe(true);
  await page.reload();
  await page.waitForLoadState('networkidle');
  expect(await same()).toBe(true);
  await page.getByRole('button', { name: 'Shrink Sunday' }).click();
  await expect.poll(async () => (await widths())[6]).toBe(56);
  await context.close();
});

test('the deployed pages know which build they are from', async ({ page, request }) => {
  const { version } = (await (await request.get('/version')).json()) as { version: string };
  const scripts: Promise<string>[] = [];
  page.on('response', response => {
    if (response.url().endsWith('.js')) scripts.push(response.text());
  });
  // Without this, every page would look out of date.
  for (const path of ['/', '/sign-in']) {
    scripts.length = 0;
    await page.goto(path, { waitUntil: 'networkidle' });
    expect((await Promise.all(scripts)).some(script => script.includes(version))).toBe(true);
  }
});

test('a page whose scripts fail to load tries again by itself, but not forever', async ({ page }) => {
  await page.clock.install();
  let loads = 0;
  let broken = true;
  page.on('request', request => {
    if (request.isNavigationRequest()) loads++;
  });
  await page.route('**/assets/root-*.js', route =>
    broken ? route.fulfill({ status: 404, contentType: 'text/html', body: '' }) : route.continue(),
  );
  const started = page.locator('html[data-started]');
  await page.goto('/sign-in', { waitUntil: 'networkidle' });
  await expect(started).toHaveCount(0);
  for (const [i, wait] of [1000, 5000, 15_000].entries()) {
    await page.clock.fastForward(wait);
    await expect.poll(() => loads).toBe(i + 2);
    await page.waitForLoadState('networkidle');
  }
  await page.clock.fastForward(60_000);
  await page.waitForTimeout(500);
  expect(loads).toBe(4);

  await page.evaluate(() => sessionStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  broken = false;
  await page.clock.fastForward(1000);
  await expect(started).toHaveCount(1);
});

test('without a connection, the deployed site says so', async ({ page, context }) => {
  await page.goto('/sign-in');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve));
  });
  await context.setOffline(true);
  await page.goto('/schedule');
  await expect(page.getByRole('heading')).toHaveText('No connection');
});

test('the app on a phone’s home screen has the club’s own icon', async ({ page, request }) => {
  await page.goto('/schedule');
  const icon = (await page.locator('link[rel=apple-touch-icon]').getAttribute('href'))!;
  expect(icon).toMatch(/\/app-icon[^/]*\.png/);
  // Not the one LibreClub falls back on.
  expect(icon).not.toBe('/app-icon.png');
  expect((await request.get(icon)).headers()['content-type']).toBe('image/png');
  const { icons } = await (await request.get('/manifest.webmanifest')).json();
  expect(icons.map(({ src }: { src: string }) => src)).toEqual([icon, icon]);
});

test('the demo’s banner stays away once it’s dismissed, in that browser only', async ({ page, browser, baseURL }) => {
  const banner = page.getByText('This is an unofficial demo');
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(import.meta.dirname, '.run/site/banner.png') });
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner).toBeHidden();
  for (const url of ['/', '/schedule']) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await expect(banner).toBeHidden();
  }
  const other = await (await browser.newContext({ baseURL })).newPage();
  await other.goto('/');
  await expect(other.getByText('This is an unofficial demo')).toBeVisible();
  await other.context().close();
});
