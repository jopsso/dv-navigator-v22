import { test, expect } from '@playwright/test';

test('Home presents the compact journey and all six tools above the mobile dock', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.locator('.apple-home-header')).toBeVisible();
  await expect(page.locator('.apple-home-access-pill')).toBeVisible();
  await expect(page.locator('.hero-card.home-focus-compact')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Проверить право на участие' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Начать проверку' })).toBeVisible();

  const tools = page.locator('.ios-app-grid .ios-app-item');
  await expect(tools).toHaveCount(6);
  for (const label of ['Допуск', 'Фото', 'AI-помощник', 'Документы', 'Библиотека', 'Новости']) {
    await expect(page.locator('.ios-app-grid .ios-app-label', { hasText: label })).toBeVisible();
  }

  const visibility = await page.locator('.ios-app-grid .ios-app-item').evaluateAll(items =>
    items.map(item => {
      const bounds = item.getBoundingClientRect();
      return {
        label: item.innerText.trim(),
        top: Math.round(bounds.top),
        bottom: Math.round(bounds.bottom),
        visible: bounds.top >= 0 && bounds.bottom <= window.innerHeight - 96,
      };
    })
  );
  expect(visibility.every(item => item.visible), JSON.stringify(visibility)).toBe(true);
  await expect(page.locator('.apple-avatar-btn')).toHaveCount(0);
});
