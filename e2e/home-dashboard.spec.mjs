import { test, expect } from '@playwright/test';

test('Splash-Onboarding automatically opens the DV-2027 Readiness Dashboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.locator('.dv-splash')).toBeVisible();
  await expect(page.locator('.dv-splash')).toContainText('DV Navigator');
  await expect(page.locator('.dv-splash-loader')).toBeVisible();
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('heading', { name: 'DV Navigator', exact: true })).toBeVisible();
  await expect(page.locator('.lg-cycle-badge')).toHaveText('DV-2027');
  await expect(page.locator('.lg-island')).toBeVisible();
  await expect(page.locator('.lg-readiness-dock')).toBeVisible();
  await expect(page.locator('.lg-readiness-trigger')).toContainText('Готовность заявки');
  await expect(page.locator('.lg-next-pill')).toBeVisible();
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});

test('FOMO dashboard keeps the two service cards, family offer and news rail without legacy navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });

  await expect(page.locator('.lg-studio-cta')).toBeVisible();
  await expect(page.locator('.lg-bento-card').filter({ hasText: 'Допуск к лотерее' })).toBeVisible();
  await expect(page.locator('.lg-bento-card').filter({ hasText: 'AI-помощник' })).toBeVisible();
  await expect(page.locator('.lg-bento-card')).toHaveCount(2);
  await expect(page.locator('.lg-family-pass')).toHaveCount(1);
  await expect(page.locator('.lg-news-card')).toHaveCount(3);
  await expect(page.locator('.lg-disclaimer')).toContainText('не связан с Госдепартаментом США');
  await expect(page.locator('.apple-home-header, .ios-app-grid, .home-command-brand, .home-cycle-card')).toHaveCount(0);
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);

  const layout = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    shellWidth: document.querySelector('.single-page-shell').getBoundingClientRect().width,
    contentWidth: document.querySelector('.single-page-home-content').getBoundingClientRect().width,
  }));
  expect(layout.contentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.shellWidth).toBe(layout.viewportWidth);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewportWidth);
});

test('Photo Check card opens the live PhotoCheckSheet in-place without changing the route', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });

  await page.locator('.lg-studio-cta').click();
  const dialog = page.getByRole('dialog', { name: 'Photo Check' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Проверка и подготовка одного фото для анкеты DV');
  await expect(dialog.getByRole('button', { name: 'Выбрать фотографию' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.lg-home')).toBeVisible();
});

test('Liquid Glass typography stays readable at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));

  const display = await page.locator('.lg-title').evaluate(element => {
    const style = getComputedStyle(element);
    return {
      size: parseFloat(style.fontSize),
      lineHeight: Math.round(parseFloat(style.lineHeight)),
      weight: style.fontWeight,
    };
  });
  expect(display.size).toBeGreaterThanOrEqual(21);
  expect(display.size).toBeLessThanOrEqual(26);
  expect(display.lineHeight).toBeGreaterThanOrEqual(23);
  expect(display.weight).toBe('760');

  const eligibilityTitle = page.locator('.lg-bento-card')
    .filter({ hasText: 'Допуск к лотерее' })
    .locator('.lg-bento-copy > strong');
  await expect(eligibilityTitle).toBeVisible();
  const tile = await eligibilityTitle.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      size: parseFloat(style.fontSize),
      lineHeight: Math.round(parseFloat(style.lineHeight)),
      weight: style.fontWeight,
      width: element.clientWidth,
      textWidth: element.scrollWidth,
    };
  });
  expect(tile.size).toBeGreaterThanOrEqual(14.5);
  expect(tile.size).toBeLessThanOrEqual(16);
  expect(tile.weight).toBe('710');
  expect(tile.textWidth).toBeLessThanOrEqual(tile.width);

  const aiQuota = page.locator('.lg-bento-quota');
  await expect(aiQuota).toBeVisible();
  const aiStatusLayout = await aiQuota.evaluate(element => ({
    height: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(aiStatusLayout.scrollHeight).toBeLessThanOrEqual(aiStatusLayout.height + 1);

  const pageWidth = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(pageWidth.content).toBeLessThanOrEqual(pageWidth.viewport);
});

test('Home next action opens Eligibility without restoring the legacy menu', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.lg-home')).toBeVisible({ timeout: 10_000 });
  await page.locator('.lg-next-pill').click();
  await expect(page).toHaveURL(/\/eligibility$/);
  await expect(page.getByRole('heading', { name: 'Допуск к лотерее' })).toBeVisible();
  await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);
});
