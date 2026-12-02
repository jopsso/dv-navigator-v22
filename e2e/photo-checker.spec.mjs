test('Photo Checker prioritizes upload and keeps single and family modes distinct on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/photo');

  await expect(page.getByRole('heading', { name: 'Проверка фото' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Один человек' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Семья до 8' })).toHaveAttribute('aria-pressed', 'false');
  const uploadAction = page.getByText('Выбрать фотографию', { exact: true });
  await expect(uploadAction).toBeVisible();
  const uploadBounds = await uploadAction.boundingBox();
  expect(uploadBounds.y + uploadBounds.height).toBeLessThanOrEqual(844);
  await expect(page.locator('.photo-privacy-details')).toBeVisible();
  const aiSwitch = page.getByRole('switch', { name: 'Расширенный AI-анализ' });
  await expect(aiSwitch).not.toBeChecked();
  const switchBounds = await page.locator('.photo-ai-consent-switch').boundingBox();
  expect(switchBounds.width).toBeGreaterThanOrEqual(50);
  expect(switchBounds.height).toBeGreaterThanOrEqual(30);

  await page.getByRole('button', { name: 'Семья до 8' }).click();
  await expect(page.getByRole('button', { name: 'Семья до 8' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.photo-batch-card')).toBeVisible();
  await expect(page.locator('.photo-dropzone')).toBeHidden();
  const terms = page.locator('.photo-family-hero .quick-purchase-terms');
  const purchaseButton = page.locator('.photo-family-hero .quick-purchase-button');
  await expect(terms).toBeVisible();
  await expect(purchaseButton).toBeVisible();
  const termsBounds = await terms.boundingBox();
  const purchaseBounds = await purchaseButton.boundingBox();
  expect(termsBounds.y + termsBounds.height).toBeLessThan(purchaseBounds.y);
  await expect(purchaseButton).toBeDisabled();
  await expect(page.locator('.photo-family-hero .quick-purchase-product-copy small')).toContainText('Разовая оплата');
});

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
  await expect(page.locator('.apple-photo-result-screen')).toBeVisible();
  const appleResultOrder = await page.evaluate(() => {
    const root = document.querySelector('.apple-photo-result-screen');
    const preview = root?.querySelector('.photo-result-preview-card');
    const guidance = root?.querySelector('.photo-result-guidance');
    return {
      display: root ? getComputedStyle(root).display : '',
      preview: preview ? Number(getComputedStyle(preview).order) : -1,
      guidance: guidance ? Number(getComputedStyle(guidance).order) : -1,
    };
  });
  expect(appleResultOrder.display).toBe('flex');
  expect(appleResultOrder.preview).toBeLessThan(appleResultOrder.guidance);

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
  await expect(page.getByRole('heading', { name: 'Проверьте перед подачей' })).toBeVisible();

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

test('high-resolution mobile uploads use a capped local inference copy and show the dated DV rules', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/photo');

  await expect(page.locator('.photo-requirements-version-note'))
    .toContainText('Сверено 2026-12-02');
  await expect(page.locator('.photo-dropzone input[type="file"][capture]')).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);

  const largePng = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 2000;
    const context = canvas.getContext('2d');
    context.fillStyle = '#f4f4f4';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#111111';
    context.fillRect(1400, 600, 200, 700);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Canvas export failed')), 'image/png');
    });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.locator('.photo-dropzone input[type="file"]').setInputFiles({
    name: 'large-portrait.png',
    mimeType: 'image/png',
    buffer: Buffer.from(largePng),
  });

  await expect(page.locator('.photo-preview-wrap img')).toBeVisible();
  await expect(page.locator('.photo-result-overview')).toBeVisible();
  await expect(page.locator('.photo-result-guidance')).toBeVisible();
  await expect(page.locator('.photo-result-preview-heading h3')).toHaveText('Ваше фото');
  const resultLayout = await page.evaluate(() => {
    const guidance = document.querySelector('.photo-result-guidance');
    const preview = document.querySelector('.photo-result-preview-card');
    const summary = document.querySelector('.photo-result-overview-copy p');
    const previewDescription = document.querySelector('.photo-result-preview-heading p');
    const comparison = guidance && preview
      ? Boolean(guidance.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING)
      : false;
    return {
      comparison,
      summaryFont: summary ? Number.parseFloat(getComputedStyle(summary).fontSize) : 0,
      previewFont: previewDescription ? Number.parseFloat(getComputedStyle(previewDescription).fontSize) : 0,
      resultOverflow: document.querySelector('.photo-result-screen')?.scrollWidth
        - document.querySelector('.photo-result-screen')?.clientWidth,
      toggleHeight: Math.min(...Array.from(document.querySelectorAll('.photo-preview-mode-toggle button'))
        .map(button => button.getBoundingClientRect().height)),
    };
  });
  expect(resultLayout.comparison).toBe(true);
  expect(resultLayout.summaryFont).toBeGreaterThanOrEqual(14);
  expect(resultLayout.previewFont).toBeGreaterThanOrEqual(12);
  expect(resultLayout.resultOverflow).toBeLessThanOrEqual(1);
  expect(resultLayout.toggleHeight).toBeGreaterThanOrEqual(40);
  const fileMeta = page.locator('.photo-result-file-meta');
  await expect(fileMeta).toContainText('3000×2000 px');
  await expect(fileMeta).toContainText('AI-анализ: 2400 × 1600 px · уменьшенная копия');
  const sourceBounds = await page.locator('.photo-original-stage').boundingBox();
  expect(sourceBounds.width / sourceBounds.height).toBeCloseTo(1.5, 2);
});

test('family photo batch remains access-gated for guests', async ({ page }) => {
  await page.goto('/photo');
  await page.getByRole('button', { name: 'Семья до 8' }).click();
  const familyCard = page.locator('.photo-batch-card');
  await expect(familyCard).toBeVisible();
  await expect(familyCard).toContainText('Проверка всей семьи');
  await expect(familyCard.locator('input[type="file"][multiple]')).toHaveCount(0);
});
