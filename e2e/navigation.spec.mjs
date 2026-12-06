import { test, expect } from '@playwright/test';

test('Single-page entry shows Splash-Onboarding, then the Readiness Dashboard with no legacy navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.locator('.dv-splash')).toBeVisible();
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
  await expect(page.locator('.lg-readiness-dock')).toBeVisible();
});

test('Internal legacy workflow routes provide one compact return to the dashboard', async ({ page }) => {
  await page.goto('/eligibility');
  await expect(page.getByRole('heading', { name: 'Допуск к лотерее' })).toBeVisible();
  const back = page.getByRole('button', { name: 'Вернуться на Readiness Dashboard' });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('Dashboard card opens Photo Check as an in-place sheet', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });

  const dashboardUrl = new URL(page.url());
  await page.locator('.lg-studio-cta').click();
  const sheet = page.getByRole('dialog', { name: 'Photo Check' });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(dashboardUrl.pathname + dashboardUrl.search);
  await expect(page.locator('.photo-workspace')).toHaveCount(0);
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('Legacy photo deep link returns to the dashboard with the Photo Check sheet open', async ({ page }) => {
  await page.goto('/photo');
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('dialog', { name: 'Photo Check' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('privacy, terms and payment support pages render without old navigation', async ({ page }) => {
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

test('Telegram WebView keeps document scroll locked and scrolls inside the single content surface', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });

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
