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
  await expect(page.getByRole('heading', { name: 'Библиотека', exact: true })).toBeVisible();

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
  await expect(page.getByRole('heading', { name: 'Библиотека', exact: true })).toBeVisible();
});

test('mobile app locks document scrolling and keeps scrolling inside the app content', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const mobileNav = page.locator('.mobile-nav');
  await mobileNav.getByRole('button', { name: 'Мой план' }).click();
  await expect(page.locator('body')).toHaveClass(/tma-scroll-locked/);

  const scrollState = await page.evaluate(() => {
    const content = document.querySelector('.native-app-shell .content-wrap');
    if (!content) return null;
    content.scrollTop = Math.max(0, content.scrollHeight - content.clientHeight);
    return {
      bodyOverflow: getComputedStyle(document.body).overflow,
      htmlOverflow: getComputedStyle(document.documentElement).overflow,
      maxLocalScroll: content.scrollHeight - content.clientHeight,
      localScrollTop: content.scrollTop,
      documentScrollTop: window.scrollY,
    };
  });

  expect(scrollState).not.toBeNull();
  expect(scrollState.bodyOverflow).toBe('hidden');
  expect(scrollState.htmlOverflow).toBe('hidden');
  expect(scrollState.maxLocalScroll).toBeGreaterThan(0);
  expect(scrollState.localScrollTop).toBeGreaterThan(0);
  expect(scrollState.documentScrollTop).toBe(0);
  await expect(mobileNav).toBeVisible();
});


test('Phase 7 final polish keeps bars separated and validation errors inside the wizard on short dark-mode screens', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/eligibility');

  await expect(page.locator('body')).toHaveClass(/tma-scroll-locked/);
  const colorScheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  expect(colorScheme).toBe('light');

  await page.locator('.bottom-action-bar').getByRole('button', { name: 'Продолжить' }).click();
  const inlineError = page.locator('.wizard-step-container .native-inline-error');
  await expect(inlineError).toBeVisible();
  const errorPosition = await inlineError.evaluate(element => getComputedStyle(element).position);
  expect(errorPosition).not.toBe('fixed');

  const bars = await page.evaluate(() => {
    const action = document.querySelector('.bottom-action-bar');
    const nav = document.querySelector('.mobile-nav');
    const actionRect = action.getBoundingClientRect();
    const navRect = nav.getBoundingClientRect();
    const content = document.querySelector('.content-wrap');
    return {
      actionBottom: actionRect.bottom,
      navTop: navRect.top,
      actionZ: Number(getComputedStyle(action).zIndex),
      navZ: Number(getComputedStyle(nav).zIndex),
      localMaxScroll: content.scrollHeight - content.clientHeight,
    };
  });

  expect(bars.actionBottom).toBeLessThanOrEqual(bars.navTop + 1);
  expect(bars.navZ).toBeGreaterThan(bars.actionZ);
  expect(bars.localMaxScroll).toBeGreaterThan(0);
  await expect(page.locator('.mobile-nav')).toBeVisible();
});


test('Phase 11 uses only navigation clearance on Home and reserves space for fixed wizard actions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const homeContent = page.locator('.native-app-shell .content-wrap');
  await expect(homeContent).toHaveClass(/has-mobile-nav-only/);
  await expect(page.locator('.native-footer')).toBeHidden();
  const homeBottomPadding = await homeContent.evaluate(element => parseFloat(getComputedStyle(element).paddingBottom));

  await page.goto('/eligibility');
  const wizardContent = page.locator('.native-app-shell .content-wrap');
  await expect(wizardContent).toHaveClass(/has-fixed-action-bar/);
  await expect(page.locator('.bottom-action-bar')).toBeVisible();
  const wizardBottomPadding = await wizardContent.evaluate(element => parseFloat(getComputedStyle(element).paddingBottom));

  expect(wizardBottomPadding).toBeGreaterThan(homeBottomPadding + 40);
});
