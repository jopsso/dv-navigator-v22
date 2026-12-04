import { test, expect } from '@playwright/test';

test('DV-2027 command center shows status, live five-step progress and the Telegram alert control', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'DV Navigator', exact: true })).toBeVisible();
  await expect(page.locator('.home-command-plan-pill')).toBeVisible();
  await expect(page.locator('.home-cycle-card')).toContainText('DV-2027');
  await expect(page.locator('.home-cycle-live-label')).toContainText(/Ожидаем окно подачи|Требуется повторная проверка/);
  await expect(page.locator('.home-cycle-card')).toContainText('11 декабря 2026 года');
  await expect(page.locator('.home-progress-card')).toBeVisible();
  await expect(page.locator('.home-progress-card [role="progressbar"]')).toBeVisible();
  await expect(page.locator('.home-next-step')).toBeVisible();
  await expect(page.locator('.home-cycle-card .home-ios-switch, .home-cycle-card .home-alert-connect')).toBeVisible();
});

test('Home bento tools, single contextual offer, three current news cards and safe-area spacing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.locator('.home-tool-photo')).toBeVisible();
  await expect(page.locator('.home-tool-eligibility')).toBeVisible();
  await expect(page.locator('.home-tool-ai')).toBeVisible();
  await expect(page.locator('.home-tool-data')).toBeVisible();
  await expect(page.locator('.home-offer-card')).toHaveCount(1);
  await expect(page.locator('.home-news-item')).toHaveCount(3);
  await expect(page.locator('.home-command-disclaimer')).toContainText('не связан с Госдепартаментом США');
  await expect(page.locator('.ios-app-grid, .personal-journey-card, .apple-home-header')).toHaveCount(0);

  const styles = await page.locator('.native-app-shell > .main-area > .content-wrap').evaluate(element => ({
    paddingBottom: getComputedStyle(element).paddingBottom,
    width: element.getBoundingClientRect().width,
    viewportWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(styles.paddingBottom).toContain('96px');
  expect(styles.scrollWidth).toBeLessThanOrEqual(styles.viewportWidth);
  expect(styles.width).toBeLessThanOrEqual(styles.viewportWidth);
});

test('Home next action opens Eligibility when the checklist is initially empty', async ({ page }) => {
  await page.goto('/');
  await page.locator('.home-next-step').click();
  await expect(page).toHaveURL(/\/eligibility$/);
  await expect(page.getByRole('heading', { name: 'Допуск к лотерее' })).toBeVisible();
});
