import { test, expect } from '@playwright/test';

test('desktop navigation updates clean URLs and follows browser history', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/DV Navigator/);

  const sideNav = page.locator('.side-nav');
  await expect(sideNav).toBeVisible();
  await sideNav.getByRole('button', { name: 'Инструменты' }).click();
  await expect(page).toHaveURL(/\/tools(?:\?.*)?$/);
  await expect(page.getByRole('heading', { name: 'Выберите нужную проверку' })).toBeVisible();

  await sideNav.getByRole('button', { name: 'Библиотека' }).click();
  await expect(page).toHaveURL(/\/library(?:\?.*)?$/);
  await expect(page.getByRole('heading', { name: 'Библиотека материалов' })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/tools(?:\?.*)?$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/library(?:\?.*)?$/);
});

test('mobile bottom navigation remains visible and navigable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const mobileNav = page.locator('.mobile-nav');
  await expect(mobileNav).toBeVisible();
  await mobileNav.getByRole('button', { name: 'Мой план' }).click();
  await expect(page).toHaveURL(/\/preparation(?:\?.*)?$/);
  await expect(mobileNav.getByRole('button', { name: 'Мой план' })).toHaveAttribute('aria-current', 'page');
});

test('privacy, terms and payment support pages render', async ({ page }) => {
  const routes = [
    { path: '/privacy', heading: 'Политика конфиденциальности' },
    { path: '/terms', heading: 'Условия цифрового доступа' },
    { path: '/paysupport', heading: 'Поддержка платежей' },
  ];

  for (const route of routes) {
    const response = await page.goto(route.path);
    expect(response?.ok(), route.path + ' should return a successful response').toBeTruthy();
    await expect(page.getByRole('heading', { name: route.heading })).toBeVisible();
  }
});

test('legacy section links resolve to canonical routes', async ({ page }) => {
  await page.goto('/?section=library');
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('heading', { name: 'Библиотека материалов' })).toBeVisible();
});


test('mobile screens stay readable without horizontal overflow on common phone widths', async ({ page }) => {
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 844 });

    for (const route of ['/', '/tools', '/profile']) {
      const response = await page.goto(route);
      expect(response?.ok(), route + ' should render at ' + width + 'px').toBeTruthy();

      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }));

      expect(dimensions.document, route + ' document width at ' + width + 'px')
        .toBeLessThanOrEqual(dimensions.viewport + 1);
      expect(dimensions.body, route + ' body width at ' + width + 'px')
        .toBeLessThanOrEqual(dimensions.viewport + 1);
      await expect(page.locator('.mobile-nav')).toBeVisible();
    }
  }
});
