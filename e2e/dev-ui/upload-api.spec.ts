import type { Page, Route } from '@playwright/test';

import { expect, test } from './fixtures.js';

// add-attachments-upload task 7.8 (AD-FORM-16 · CG-TEST-06 · CG-I18N-01) — runs in my-360x800 and en-360x800.
// The catalogue build has no API, so the real `uploadAttachment` talks to a stand-in: the page's own requests for
// `POST /api/v1/attachments` and `GET /api/v1/attachments/{id}/url` are answered here with the bodies of the spec.
// Ko Aung uploads `logo-a.png` (the progress bar, then the thumbnail; Save is disabled while it runs), uploads
// `holiday.jpg` whose content is a PDF (the server's 422 is shown in the language of the page) and removes the file.

// A 1 × 1 PNG: the thumbnail's picture and the content of logo-a.png.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const LOGO_ID = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const ALLOWED = ['JPEG', 'PNG', 'WebP', 'HEIC'];
// The texts of the brief (`error.file_type_not_allowed`) with `allowed` joined by ", ".
const REFUSED = {
  en: 'This file type is not allowed. Allowed: JPEG, PNG, WebP, HEIC.',
  my: 'ဒီဖိုင်အမျိုးအစား မရပါ။ ရတာ: JPEG, PNG, WebP, HEIC။',
} as const;

const created = {
  id: LOGO_ID,
  image: { width: 1, height: 1, variants: ['original'] },
};

const problem = {
  type: 'about:blank',
  title: 'Unprocessable',
  status: 422,
  code: 'file_type_not_allowed',
  context: { allowed: ALLOWED },
  request_id: 'req-e2e',
};

/** Answers the two calls; the first upload waits until `release()` so the running state can be looked at. */
async function standIn(page: Page): Promise<{ release: () => void }> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/api/v1/attachments', async (route: Route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('filename="holiday.jpg"')) {
      await route.fulfill({
        status: 422,
        contentType: 'application/problem+json',
        body: JSON.stringify(problem),
      });
      return;
    }
    await held;
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(created),
    });
  });
  await page.route(`**/api/v1/attachments/${LOGO_ID}/url**`, async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        url: `data:image/png;base64,${PNG_BASE64}`,
        expires_at: '2026-10-05T10:10:00+06:30',
      }),
    });
  });
  return { release };
}

test.describe('add-attachments-upload · ui-foundation · The upload field shows progress and the refusals of the server', () => {
  test('Scenario: Ko Aung uploads a logo, is refused a renamed PDF and removes the file', async ({
    page,
    lang,
    openCatalogue,
  }) => {
    const { release } = await standIn(page);
    await openCatalogue();
    const demo = page.getByTestId('upload-api');
    const save = demo.locator('button[type="submit"]');
    await expect(save).toBeEnabled();

    // logo-a.png: the bar while it runs, Save disabled; then the thumbnail.
    await demo.locator('input[type="file"]').setInputFiles({
      name: 'logo-a.png',
      mimeType: 'image/png',
      buffer: Buffer.from(PNG_BASE64, 'base64'),
    });
    await expect(demo.getByRole('progressbar')).toBeVisible();
    await expect(save).toBeDisabled();
    release();
    const row = demo.locator('[data-slot="uploaded-files"] li');
    await expect(row).toHaveCount(1);
    await expect(row.locator('img')).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect(demo.getByRole('progressbar')).toHaveCount(0);
    await expect(save).toBeEnabled();

    // holiday.jpg holds a PDF: the server's 422, in the language of the page, and no second row.
    await demo.locator('input[type="file"]').setInputFiles({
      name: 'holiday.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from('%PDF-1.7\n'),
    });
    await expect(demo.getByRole('alert')).toContainText(REFUSED[lang]);
    await expect(demo.getByRole('alert')).toContainText('holiday.jpg');
    await expect(row).toHaveCount(1);

    // Remove: the row goes (the stand-in has no remove call — a staging file is dropped from the field only).
    await row.getByRole('button').click();
    await expect(row).toHaveCount(0);
  });
});
