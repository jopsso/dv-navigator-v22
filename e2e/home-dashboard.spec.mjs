import { test, expect } from '@playwright/test';

test('DV-2027 command center shows live status, five-step readiness and Telegram alert control', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'DV Navigator', exact: true })).toBeVisible();
  await expect(page.locator('.lg-plan-pill')).toBeVisible();
  await expect(page.locator('.lg-cycle-badge')).toHaveText('DV-2027');
  await expect(page.locator('.lg-island')).toBeVisible();
  await expect(page.locator('.lg-readiness-dock')).toBeVisible();
  await expect(page.locator('.lg-readiness-trigger')).toContainText('Готовность заявки');
  await expect(page.locator('.lg-readiness-trigger')).toContainText('Этап');
  await expect(page.locator('.lg-next-pill')).toBeVisible();
  await expect(page.locator('.lg-island-alert-btn')).toBeVisible();
});

test('Home Liquid Glass tools, one contextual offer, three news cards and safe-area navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.locator('.lg-studio-cta')).toBeVisible();
  await expect(page.locator('.lg-bento-card').filter({ hasText: 'Допуск к лотерее' })).toBeVisible();
  await expect(page.locator('.lg-bento-card').filter({ hasText: 'AI-помощник' })).toBeVisible();
  await expect(page.locator('.lg-bento-card')).toHaveCount(2);
  await expect(page.locator('.lg-family-pass')).toHaveCount(1);
  await expect(page.locator('.lg-news-card')).toHaveCount(3);
  await expect(page.locator('.lg-disclaimer')).toContainText('не связан с Госдепартаментом США');
  await expect(page.locator('.apple-home-header, .ios-app-grid, .home-command-brand, .home-cycle-card')).toHaveCount(0);

  const layout = await page.locator('.native-app-shell .mobile-nav').evaluate(element => ({
    position: getComputedStyle(element).position,
    bottom: parseFloat(getComputedStyle(element).bottom),
    width: element.getBoundingClientRect().width,
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(layout.position).toBe('fixed');
  expect(layout.bottom).toBeGreaterThanOrEqual(12);
  expect(layout.width).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewportWidth);
});

test('Liquid Glass typography stays readable at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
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

test('Home next action opens Eligibility when the checklist is initially empty', async ({ page }) => {
  await page.goto('/');
  await page.locator('.lg-next-pill').click();
  await expect(page).toHaveURL(/\/eligibility$/);
  await expect(page.getByRole('heading', { name: 'Допуск к лотерее' })).toBeVisible();
});
