import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import encodeQR from 'qr';
import { sheetLink } from '../test/sheet';

const shot = (page: Page, name: string) =>
  page.screenshot({ path: path.join(import.meta.dirname, `../../base/e2e/.run/gym/${name}.png`), fullPage: true });

async function lookAround(page: Page, as: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `Look around as ${as}` }).click();
  await expect(page.getByRole('heading', { name: 'Schedule' })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

const photo = (text: string) => ({
  name: 'sheet.gif',
  mimeType: 'image/gif',
  buffer: Buffer.from(encodeQR(text, 'gif', { scale: 5, border: 6 })),
});

/** A camera that sees this code, or none at all. */
const setCamera = (page: Page, text: string | null) =>
  page.addInitScript(
    dots => {
      navigator.mediaDevices.getUserMedia = async () => {
        if (!dots) throw new DOMException('No', 'NotAllowedError');
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [1280, 720];
        const context = canvas.getContext('2d')!;
        const draw = () => {
          context.fillStyle = 'white';
          context.fillRect(0, 0, 1280, 720);
          context.fillStyle = 'black';
          dots.forEach((row, y) => row.forEach((dark, x) => dark && context.fillRect(300 + x * 7, 40 + y * 7, 7, 7)));
        };
        draw();
        setInterval(draw, 100);
        return canvas.captureStream(10);
      };
    },
    text && encodeQR(text, 'raw'),
  );

const stamp = (daysAgo: number) =>
  `${Temporal.Now.plainDateISO('America/Los_Angeles').subtract({ days: daysAgo }).toString().replaceAll('-', '')}173005`;

test('a member scans their own sheet with the camera, once, and can take it back', async ({ page }) => {
  await setCamera(page, sheetLink({ taken: stamp(2) }));
  // Nothing about the sheet goes to InBody.
  const elsewhere: string[] = [];
  page.on('request', request => {
    if (request.url().includes('inbody.com')) elsewhere.push(request.url());
  });
  await lookAround(page, 'a member');
  await page.goto('/assessments');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Scan an InBody sheet' }).click();
  const read = page.getByRole('region', { name: 'From your sheet' });
  await expect(read.getByText(/5:30\sPM/)).toBeVisible();
  await expect(read.getByText(/^176\.4\slb$/)).toBeVisible();
  await expect(read.getByText('ID ending in 0100')).toBeVisible();
  await expect(read.getByText('20%')).toBeVisible();
  await read.getByText('kg', { exact: true }).click();
  await expect(read.getByText(/^80\skg$/)).toBeVisible();
  await read.getByText('lb', { exact: true }).click();
  await shot(page, 'scan-read');
  await read.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Weight' }).getByText(/^176\.4\slb$/)).toBeVisible();
  await expect(page.getByText('Added by you')).toHaveCount(1);
  await shot(page, 'scan-saved');

  await page.getByRole('button', { name: 'Scan an InBody sheet' }).click();
  await read.getByRole('button', { name: 'Save' }).click();
  await expect(read.getByRole('alert')).toContainText('already added');
  await read.getByRole('button', { name: 'Never mind' }).click();

  // Only the one they added.
  await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(1);
  await page.getByRole('button', { name: /^Remove / }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(page.getByText('Added by you')).toHaveCount(0);
  expect(elsewhere).toEqual([]);
});

test('a coach without a camera uses a photo, which keeps their note', async ({ page }) => {
  await setCamera(page, null);
  await lookAround(page, 'a coach');
  await page.goto('/manage/assessments');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Find a member').fill('grace');
  await page
    .getByRole('link', { name: /^Grace/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Add an assessment' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Note', { exact: true }).fill('First visit.');
  await page.getByRole('button', { name: 'Scan an InBody sheet' }).click();
  const scanner = page.getByRole('region', { name: 'Scan an InBody sheet' });
  await expect(scanner.getByText(/camera is blocked/)).toBeVisible();
  const file = scanner.locator('input[type=file]');
  await file.setInputFiles(photo('https://example.com/menu'));
  await expect(scanner.getByRole('alert')).toContainText('different QR code');
  await shot(page, 'scan-no-camera');
  await file.setInputFiles(photo(sheetLink({ taken: stamp(3) })));
  await expect(page.getByText(/Make sure this is Grace\sChen’s sheet/)).toBeVisible();
  // It starts out in the unit used last, which another test can change.
  await page.getByText('lb', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Weight (lb)' })).toHaveValue('176.4');
  await page.getByText('kg', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Weight (kg)' })).toHaveValue('80');
  await expect(page.getByRole('textbox', { name: 'Muscle (kg)' })).toHaveValue('36.2');
  await expect(page.getByRole('textbox', { name: 'Visceral fat level' })).toHaveValue('7');
  // A correction stays when the unit changes, and changes with it.
  await page.getByRole('textbox', { name: 'Muscle (kg)' }).fill('40');
  await page.getByRole('textbox', { name: 'Body fat' }).fill('21');
  await page.getByText('lb', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Muscle (lb)' })).toHaveValue('88.2');
  await expect(page.getByRole('textbox', { name: 'Weight (lb)' })).toHaveValue('176.4');
  await expect(page.getByRole('textbox', { name: 'Body fat' })).toHaveValue('21');
  await page.getByRole('button', { name: 'Clear the scan' }).click();
  await expect(page.getByRole('textbox', { name: 'Weight (lb)' })).toHaveValue('');
  await page.getByRole('button', { name: 'Scan an InBody sheet' }).click();
  await file.setInputFiles(photo(sheetLink({ taken: stamp(3) })));
  await page.getByText('kg', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Weight (kg)' })).toHaveValue('80');
  await expect(page.getByLabel('Note', { exact: true })).toHaveValue('First visit.');
  await shot(page, 'scan-filled');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Added.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Weight' }).getByText(/^80\skg$/)).toBeVisible();
  await page.getByRole('button', { name: /^Edit / }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Yes, remove it' }).click();
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);
});

test('the camera keeps looking after a different code', async ({ page }) => {
  await setCamera(page, 'https://example.com/menu');
  await lookAround(page, 'a member');
  await page.goto('/assessments');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Scan an InBody sheet' }).click();
  const scanner = page.getByRole('region', { name: 'Scan an InBody sheet' });
  await expect(scanner.getByRole('alert')).toContainText('different QR code');
  await expect(scanner.getByLabel('What the camera sees')).toBeVisible();
  await shot(page, 'scan-camera');
  await scanner.getByRole('button', { name: 'Never mind' }).click();
  await expect(scanner).toHaveCount(0);
});

test('a sheet from tomorrow says why it can’t be saved', async ({ page }) => {
  await setCamera(page, sheetLink({ taken: stamp(-1) }));
  await lookAround(page, 'a member');
  await page.goto('/assessments');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Scan an InBody sheet' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('alert')).toContainText('the scale’s clock may be off');
});
