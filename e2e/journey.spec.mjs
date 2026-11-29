import { test, expect } from '@playwright/test';

test('home next-step action opens the relevant preparation task', async ({ page }) => {
  await page.goto('/');
  const journey = page.locator('.home-dashboard .personal-journey-card');
  await expect(journey).toBeVisible();
  await expect(journey.getByRole('progressbar', { name: 'Прогресс персонального маршрута' })).toBeVisible();
  await journey.getByRole('button', { name: /Перейти к шагу|Открыть мой план/ }).click();
  await expect(page).toHaveURL(/\/(eligibility|preparation)$/);
});

test('preparation plan updates journey progress after a local checklist action', async ({ page }) => {
  await page.goto('/preparation');
  const journey = page.locator('.plan-journey-card');
  const progress = journey.getByRole('progressbar', { name: 'Прогресс персонального маршрута' });
  await expect(journey).toBeVisible();
  await expect(progress).toHaveAttribute('aria-valuenow', '0');

  const firstTask = page.locator('.check-row').first();
  await firstTask.click();
  await expect(firstTask.locator('input')).toBeChecked();
  await expect(progress).toHaveAttribute('aria-valuenow', '17');
  await expect(page.locator('.native-checklist-group')).toBeVisible();
  await expect(page.locator('.native-info-box.native-sync-box')).toContainText(/Без входа отметки действуют только в этой сессии/);
  await expect(page.getByText(/Откройте Mini App через Telegram/)).toBeVisible();
});

test('Winner Center keeps its access boundary for a guest', async ({ page }) => {
  await page.goto('/winner');
  await expect(page.getByRole('heading', { name: 'Winner Center доступен по тарифу Winner Plus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Посмотреть тарифы' })).toBeVisible();
  await expect(page.locator('.winner-tabs')).toHaveCount(0, 'Winner Plus tabs must not render for guests');
  await expect(page.getByRole('tablist')).toHaveCount(0);
});


test('document checker validates file signatures locally and exposes the personal checklist', async ({ page }) => {
  await page.goto('/documents');
  await expect(page.getByRole('heading', { name: 'Проверка и подготовка документов' })).toBeVisible();
  await expect(page.locator('.native-document-wrapper')).toBeVisible();
  await expect(page.locator('.native-document-wrapper .document-checker-card')).toBeVisible();
  await expect(page.locator('.native-document-wrapper .document-checklist-card')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Личный список подготовки' })).toBeVisible();

  const fileInput = page.locator('.document-file-picker input[type="file"]');
  await fileInput.setInputFiles({
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\nLocal test only'),
  });
  await expect(page.getByText('PDF · базовая проверка пройдена')).toBeVisible();
  await expect(page.getByText(/не проверяет подлинность документа/)).toBeVisible();
});

test('AI assistant explains its authentication boundary for guests', async ({ page }) => {
  await page.goto('/assistant');
  await expect(page.getByRole('heading', { name: 'AI-помощник DV Navigator' })).toBeVisible();
  await expect(page.getByText(/Войдите через Telegram/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Задать вопрос' })).toBeDisabled();
});

test('profile shows the personal DV hub and keeps the guest access boundary', async ({ page }) => {
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Профиль' })).toBeVisible();
  await expect(page.locator('.profile-hero')).toBeVisible();
  await expect(page.locator('.profile-summary-grid')).toContainText(/DV-2027|DV-2028/);
  await expect(page.locator('.profile-next-step')).toBeVisible();
  await expect(page.locator('.profile-content-grid .profile-login-panel')).toBeVisible();
  await expect(page.locator('.profile-ai-quota')).toContainText('15 вопросов в сутки');
  await expect(page.locator('.profile-delete-request')).toContainText('удаление аккаунта');
  await expect(page.locator('.profile-admin-panel')).toHaveCount(0);
  await expect(page.locator('.admin-link')).toHaveCount(0);
  await expect(page.locator('a[href="/admin/payments"]')).toHaveCount(0);
});