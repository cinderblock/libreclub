/** What the tests on the demo share. */
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';

export const shot = (page: Page, name: string, fullPage = true) =>
  page.screenshot({ path: path.join(import.meta.dirname, `.run/demo/${name}.png`), fullPage });

/** Every card's height, to show that nothing moved. */
export const heights = (days: Locator) =>
  days
    .locator('.mantine-Card-root')
    .evaluateAll(all => all.map(card => Math.round(card.getBoundingClientRect().height)));

export async function lookAround(page: Page, as: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `Look around as ${as}` }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
}
