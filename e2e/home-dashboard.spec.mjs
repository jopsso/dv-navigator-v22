import { test, expect } from '@playwright/test';

test('Dashboard renders the new Tailwind design using live readiness data', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const dashboard = page.getByTestId('readiness-dashboard');
  await expect(dashboard).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('header').getByText('DV Navigator', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Подготовка к DV-2027' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ваши этапы' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Быстрый доступ' })).toBeVisible();
  await expect(dashboard.getByText('Photo Check')).toBeVisible();
  await expect(dashboard).toContainText('не связан с Государственным департаментом США');
  await expect(page.locator('.lg-home, .lg-island, .lg-hero-pass, .lg-bento-dock')).toHaveCount(0);
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('Dashboard shows its five real preparation steps and the next action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const dashboard = page.getByTestId('readiness-dashboard');
  await expect(dashboard).toBeVisible({ timeout: 10_000 });
  for (const title of [
    'Допуск к DV-2027',
    'Паспорт и латиница ФИО',
    'Состав семьи в анкете',
    'Фото 600×600 JPEG',
    'Регистрационный сбор $1',
  ]) {
    await expect(dashboard.getByText(title, { exact: true })).toBeVisible();
  }
  await expect(page.getByTestId('dashboard-next-step')).toBeVisible();
});

test('Photo Check opens the production PhotoCheckSheet in-place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });

  const dashboardUrl = new URL(page.url());
  await page.getByTestId('photo-check-open').click();
  const dialog = page.getByRole('dialog', { name: 'Photo Check' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Проверка и подготовка одного фото для анкеты DV');
  await expect(dialog.getByRole('button', { name: 'Выбрать фотографию' })).toBeVisible();
  await expect(page).toHaveURL(dashboardUrl.pathname + dashboardUrl.search);
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible();
});

test('Tailwind dashboard typography and layout remain readable at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));

  const title = page.getByRole('heading', { name: 'Подготовка к DV-2027' });
  const titleMetrics = await title.evaluate(element => {
    const style = getComputedStyle(element);
    return { size: parseFloat(style.fontSize), lineHeight: parseFloat(style.lineHeight), weight: style.fontWeight };
  });
  expect(titleMetrics.size).toBeGreaterThanOrEqual(24);
  expect(titleMetrics.size).toBeLessThanOrEqual(27);
  expect(titleMetrics.lineHeight).toBeGreaterThan(titleMetrics.size);
  expect(titleMetrics.weight).toBe('600');

  const width = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    shell: document.querySelector('.single-page-shell').getBoundingClientRect().width,
    content: document.querySelector('.single-page-home-content').getBoundingClientRect().width,
  }));
  expect(width.shell).toBe(width.viewport);
  expect(width.content).toBeLessThanOrEqual(width.viewport);
  expect(width.document).toBeLessThanOrEqual(width.viewport);
});

test('Next dashboard action opens Eligibility without restoring legacy navigation', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('dashboard-next-step').click();
  await expect(page).toHaveURL(/\/eligibility$/);
  await expect(page.getByRole('heading', { name: 'Допуск к лотерее' })).toBeVisible();
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});
