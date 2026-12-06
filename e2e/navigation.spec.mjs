import { test, expect } from '@playwright/test';

test('Single-page entry opens the new Tailwind Readiness Dashboard in demo mode', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('heading', { name: 'Подготовка к DV-2027' })).toBeVisible();
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('Internal workflow routes provide one compact return to the new dashboard', async ({ page }) => {
  await page.goto('/eligibility');
  await expect(page.getByRole('heading', { name: 'Допуск к лотерее' })).toBeVisible();
  const back = page.getByRole('button', { name: 'Вернуться на Readiness Dashboard' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('Photo Check opens as an in-place sheet from the new dashboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });
  const dashboardUrl = new URL(page.url());
  await page.getByTestId('photo-check-open').click();
  const sheet = page.getByRole('dialog', { name: 'Photo Check' });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(dashboardUrl.pathname + dashboardUrl.search);
  await expect(page.locator('.photo-workspace')).toHaveCount(0);
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('Legacy photo deep link returns to dashboard with Photo Check open', async ({ page }) => {
  await page.goto('/photo');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('dialog', { name: 'Photo Check' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('Privacy, terms and payment support pages render without old navigation', async ({ page }) => {
  const routes = [
    { path: '/privacy', heading: 'Политика конфиденциальности' },
    { path: '/terms', heading: 'Условия цифрового доступа' },
    { path: '/paysupport', heading: 'Поддержка платежей' },
  ];
  for (const route of routes) {
    const response = await page.goto(route.path);
    expect(response?.ok(), route.path + ' should return a successful response').toBeTruthy();
    await expect(page.getByRole('heading', { name: route.heading })).toBeVisible();
    await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
  }
});

test('Telegram WebView keeps document scroll locked and scrolls inside the dashboard content surface', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('readiness-dashboard')).toBeVisible({ timeout: 10_000 });

  const scrollState = await page.evaluate(() => {
    const content = document.querySelector('.single-page-home-content');
    content.scrollTop = Math.max(0, content.scrollHeight - content.clientHeight);
    return {
      bodyOverflow: getComputedStyle(document.body).overflow,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
      maxLocalScroll: content.scrollHeight - content.clientHeight,
      localScrollTop: content.scrollTop,
      documentScrollTop: window.scrollY,
      navigationCount: document.querySelectorAll('.mobile-nav, .side-nav').length,
    };
  });

  expect(scrollState.bodyOverflow).toBe('hidden');
  expect(scrollState.htmlOverflow).toBe('hidden');
  expect(scrollState.maxLocalScroll).toBeGreaterThan(0);
  expect(scrollState.localScrollTop).toBeGreaterThan(0);
  expect(scrollState.documentScrollTop).toBe(0);
  expect(scrollState.navigationCount).toBe(0);
});
