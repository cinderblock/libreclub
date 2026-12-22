import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(import.meta.dirname, `.run/demo/${name}.png`), fullPage: true });

test('a visitor looks around as a member, then as the owner', async ({ page }) => {
  await page.goto('/');
  await shot(page, 'demo-choose');
  await page.getByRole('button', { name: 'Look around as a member' }).click();
  await expect(page.getByText('Member view')).toBeVisible();
  await page
    .getByRole('button', { name: /^Book:/ })
    .first()
    .click();
  await expect(page.getByText('You’re booked')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Cancel:/ })).toBeVisible();
  await shot(page, 'demo-schedule');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'demo-schedule-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  await page.getByRole('link', { name: 'Me', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Morgan Reyes' })).toBeVisible();
  await expect(page.getByText('Passkeys')).toHaveCount(0);

  await page.getByRole('link', { name: 'Switch' }).click();
  await page.getByRole('button', { name: 'Look around as the owner' }).click();
  await expect(page.getByText('Owner view')).toBeVisible();
  await page.getByRole('link', { name: 'Members' }).click();
  const role = page.getByRole('radiogroup', { name: 'Role for Aisha Khan' });
  await expect(role.getByText('Coach')).toBeVisible();
  // Making someone an owner asks first.
  await role.getByText('Owner').click();
  await shot(page, 'demo-members');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(role.getByRole('radio', { name: 'Member' })).toBeChecked();
  // Every link in the menu fits on a small phone.
  await page.setViewportSize({ width: 360, height: 700 });
  await expect(page.getByRole('link', { name: 'Me', exact: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole('link', { name: 'Weekly classes' }).click();
  await expect(page.getByRole('heading', { name: 'Weekly classes' })).toBeVisible();
  await shot(page, 'demo-series');
});

test('the demo offers no emailed links or passkeys', async ({ request, baseURL }) => {
  for (const url of ['/api/auth/sign-in/magic-link', '/api/auth/passkey/generate-register-options']) {
    const response = await request.post(url, { data: { email: 'someone@example.com' }, headers: { origin: baseURL! } });
    expect(response.status()).toBe(404);
  }
});

// Last, because it uses up the limit for the tests above too.
test('one visitor cannot flood the demo with changes', async ({ request }) => {
  // More than two minutes' worth, in case a new minute starts partway through.
  const responses = await Promise.all(Array.from({ length: 65 }, () => request.post('/api/auth/sign-in/magic-link')));
  expect(responses.filter(response => response.status() === 429).length).toBeGreaterThan(0);
  expect((await request.get('/sign-in')).status()).toBe(200);
});
