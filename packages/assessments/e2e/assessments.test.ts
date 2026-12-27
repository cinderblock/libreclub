import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(import.meta.dirname, `../../base/e2e/.run/gym/${name}.png`), fullPage: true });

async function lookAround(page: Page, as: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `Look around as ${as}` }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test('a member sees how their numbers changed, and only their own', async ({ page }) => {
  await lookAround(page, 'a member');
  await page.goto('/me');
  await page.getByRole('link', { name: 'My assessments' }).click();
  await expect(page.getByRole('heading', { name: 'My assessments' })).toBeVisible();
  const fat = page.getByRole('region', { name: 'Body fat' });
  await expect(fat.getByText('21.8%')).toBeVisible();
  await expect(fat.getByText(/^−6\.9\spoints since/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, 'progress');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await fat.locator('[class*=point]').first().hover();
  await expect(page.getByRole('tooltip')).toContainText('28.7%');
  // It leaves the numbers above the plot readable.
  const top = async (box: ReturnType<Page['locator']>) => (await box.boundingBox())!.y;
  expect(await top(page.getByRole('tooltip'))).toBeGreaterThan(await top(fat.getByText(/points since/)));
  await shot(page, 'progress-wide-dark');
  for (const place of ['/manage/assessments', '/manage/assessments/demo-3'])
    expect((await page.request.get(place)).status()).toBe(403);
});

test('a coach adds an assessment, corrects it, and takes it away', async ({ page }) => {
  await lookAround(page, 'a coach');
  await page.goto('/manage/assessments');
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('None yet').first()).toBeVisible();
  await page.getByLabel('Find a member').fill('riley');
  await shot(page, 'assessments');
  await page.getByRole('link', { name: /^Riley/ }).click();
  await expect(page.getByRole('heading', { name: 'Add an assessment' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter at least one number, or a note.');
  await page.getByText('kg', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Weight' }).fill('82.5');
  await page.getByRole('textbox', { name: 'Body fat' }).fill('19.4');
  await page.getByLabel('Note', { exact: true }).fill('Squats look great.');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Added.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Weight' }).getByText(/^82\.5\skg$/)).toBeVisible();
  await shot(page, 'assessment-added');
  // The next one starts out in the same unit.
  await page.getByRole('button', { name: 'Add an assessment' }).click();
  await expect(page.getByRole('textbox', { name: 'Weight (kg)' })).toHaveValue('');
  await page.getByRole('button', { name: 'Never mind' }).click();

  await page.getByRole('button', { name: /^Edit / }).click();
  const weight = page.getByRole('listitem').getByRole('textbox', { name: 'Weight' });
  await expect(weight).toHaveValue('82.5');
  await weight.fill('81.5');
  await shot(page, 'assessment-edit');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('region', { name: 'Weight' }).getByText(/^81\.5\skg$/)).toBeVisible();

  await page.getByRole('button', { name: /^Edit / }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);
});
