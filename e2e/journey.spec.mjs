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
  await expect(progress).toHaveAttribute('aria-valuenow', '20');
  await expect(page.getByText(/Откройте Mini App через Telegram/)).toBeVisible();
});

test('Winner Center keeps its access boundary for a guest', async ({ page }) => {
  await page.goto('/winner');
  await expect(page.getByRole('heading', { name: 'Winner Center доступен по тарифу Winner Plus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Посмотреть тарифы' })).toBeVisible();
});
