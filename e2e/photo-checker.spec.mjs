import { test, expect } from '@playwright/test';

async function makeImageFile(page, mimeType) {
  return page.evaluate(async (type) => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 800;
    const context = canvas.getContext('2d');
    context.fillStyle = '#f4f4f4';
    context.fillRect(0, 0, 600, 800);
    context.fillStyle = '#111111';
    context.fillRect(270, 290, 60, 220);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Canvas export failed')), type, 0.92);
    });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, mimeType);
}

test('Photo Checker trusts file signatures rather than names or MIME labels', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/photo');

  const upload = page.locator('.photo-dropzone input[type="file"]');
  await expect(upload).toBeAttached();

  const pngBytes = await makeImageFile(page, 'image/png');
  await upload.setInputFiles({
    name: 'portrait.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(pngBytes),
  });

  await expect(page.locator('.photo-preview-wrap img')).toBeVisible();
  await expect(page.locator('.photo-original-stage')).toBeVisible();
  await expect(page.locator('.photo-result-overview')).toBeVisible();
  await expect(page.locator('.photo-result-guidance')).toBeVisible();
  await expect(page.locator('.photo-result-full-report')).toHaveJSProperty('open', false);
  await expect(page.locator('.photo-crop-workbench--disclosure')).toHaveJSProperty('open', false);
  await expect(page.getByRole('button', { name: 'Исходник' })).toHaveAttribute('aria-pressed', 'true');
  const sourceBounds = await page.locator('.photo-original-stage').boundingBox();
  expect(sourceBounds.width / sourceBounds.height).toBeCloseTo(0.75, 2);
  const cropToggle = page.getByRole('button', { name: 'Итоговый квадрат' });
  await expect(cropToggle).toBeEnabled();
  await cropToggle.click();
  await expect(cropToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.photo-crop-stage')).toBeVisible();
  await expect(page.locator('.photo-crop-review-note[role="note"]')).toContainText('центральный квадрат');
  const cropBounds = await page.locator('.photo-crop-stage').boundingBox();
  expect(cropBounds.width / cropBounds.height).toBeCloseTo(1, 2);
  await page.getByRole('button', { name: 'Исходник' }).click();
  await expect(page.getByRole('button', { name: 'Исходник' })).toHaveAttribute('aria-pressed', 'true');
  const technicalDetails = page.locator('.photo-technical-details');
  await expect(technicalDetails).toHaveJSProperty('open', false);
  await technicalDetails.locator('summary').click();
  await expect(technicalDetails).toHaveJSProperty('open', true);
  await expect(page.locator('.wizard-step-container')).toContainText('PNG');
  const formatCheck = page.locator('.native-list-group .native-list-item').filter({ hasText: 'Формат JPEG' }).first();
  await expect(formatCheck).toContainText('Нужен настоящий JPEG-файл');
  await expect(page.getByRole('heading', { name: /Ручная сверка \(10 пунктов\)/ })).toBeVisible();

  await page.getByRole('button', { name: 'Заменить' }).click();
  const jpegBytes = await makeImageFile(page, 'image/jpeg');
  await page.locator('.photo-dropzone input[type="file"]').setInputFiles({
    name: 'portrait.png',
    mimeType: 'image/png',
    buffer: Buffer.from(jpegBytes),
  });

  await expect(page.locator('.photo-preview-wrap img')).toBeVisible();
  await expect(page.locator('.wizard-step-container')).toContainText('JPEG');
  const jpegFormatCheck = page.locator('.native-list-group .native-list-item').filter({ hasText: 'Формат JPEG' }).first();
  await expect(jpegFormatCheck).toContainText('Содержимое файла распознано как JPEG');
});

test('family photo batch remains access-gated for guests', async ({ page }) => {
  await page.goto('/photo');
  const familyCard = page.locator('.photo-batch-card');
  await expect(familyCard).toBeVisible();
  await expect(familyCard).toContainText('Семейный режим');
  await expect(familyCard).toContainText('Проверка всей семьи');
  await expect(familyCard.locator('input[type="file"][multiple]')).toHaveCount(0);
});
