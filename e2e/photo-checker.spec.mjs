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

test('Photo Check Sheet runs local analysis and shows the one-time 149 Stars export', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });

  await page.getByTestId('photo-check-open').click();
  const dialog = page.getByRole('dialog', { name: 'Photo Check' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Проверка и подготовка одного фото для анкеты DV');
  await expect(dialog.getByRole('button', { name: 'Выбрать фотографию' })).toBeVisible();

  const imageBytes = await makeImageFile(page, 'image/png');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'photo-check-test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(imageBytes),
  });

  await expect(dialog.getByText('ПРОВЕРКА В ПРОЦЕССЕ')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Результаты анализа' })).toBeVisible({ timeout: 25_000 });
  await expect(dialog).toContainText('149 Telegram Stars');
  await expect(dialog).toContainText('Один готовый JPEG');
  await expect(dialog).toContainText('Ретушь лица и замена фона не выполняются');
  await expect(dialog).toContainText('240 000 байт');
  const checkoutButton = dialog.getByRole('button', {
    name: process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true'
      ? 'Разблокировать экспорт · 149 ⭐'
      : 'Оплата временно отключена',
  });
  await expect(checkoutButton).toBeVisible();
  if (process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED !== 'true') await expect(checkoutButton).toBeDisabled();
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('Legacy /photo URL redirects to the dashboard and opens the same Photo Check Sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/photo');

  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });
  const dialog = page.getByRole('dialog', { name: 'Photo Check' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Выбрать фотографию' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.photo-workspace, .photo-dropzone, .photo-page-settings')).toHaveCount(0);
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});
