import { test, expect } from '@playwright/test';

test('desktop navigation updates clean URLs and follows browser history', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/DV Navigator/);

  const sideNav = page.locator('.side-nav');
  await expect(sideNav).toBeVisible();
  await sideNav.getByRole('button', { name: 'Сервисы' }).click();
  await expect(page).toHaveURL(/\/tools(?:\?.*)?$/);
  await expect(page.getByRole('heading', { name: 'Сервисы', exact: true })).toBeVisible();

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


test('Phase 7 final polish keeps bars separated and prevents continuing without a birth country on short dark-mode screens', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/eligibility');

  await expect(page.locator('body')).toHaveClass(/tma-scroll-locked/);
  const colorScheme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
  expect(colorScheme).toBe('light');

  const continueButton = page.locator('.bottom-action-bar').getByRole('button', { name: 'Продолжить' });
  await expect(continueButton).toBeDisabled();
  await expect(page.locator('.wizard-step-container .native-inline-error')).toHaveCount(0);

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


test('Phase 12 fixed wizard bars stay viewport-fixed outside transform animations', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/eligibility');

  const inspectFixedActionBar = async () => page.locator('.bottom-action-bar').evaluate(action => {
    const transformedAncestors = [];
    for (let node = action.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.transform !== 'none') {
        transformedAncestors.push({ className: typeof node.className === 'string' ? node.className : node.tagName, transform: style.transform });
      }
    }
    const backgroundColor = getComputedStyle(action).backgroundColor;
    const colorMatch = backgroundColor.match(/^rgba?\(([^)]+)\)$/);
    const colorChannels = colorMatch ? colorMatch[1].split(',').map(value => Number.parseFloat(value.trim())) : [];
    return {
      position: getComputedStyle(action).position,
      backgroundColor,
      backgroundRed: colorChannels[0],
      backgroundGreen: colorChannels[1],
      backgroundBlue: colorChannels[2],
      backgroundAlpha: colorChannels[3] ?? 1,
      zIndex: getComputedStyle(action).zIndex,
      contentPaddingBottom: parseFloat(getComputedStyle(document.querySelector('.content-wrap')).paddingBottom),
      contentAnimation: getComputedStyle(document.querySelector('.content-wrap')).animationName,
      wizardAnimation: getComputedStyle(document.querySelector('.fullscreen-wizard')).animationName,
      transformedAncestors,
    };
  });

  await expect(page.locator('.bottom-action-bar')).toBeVisible();
  let layout = await inspectFixedActionBar();
  expect(layout.position).toBe('fixed');
  expect(layout.backgroundRed).toBeGreaterThanOrEqual(240);
  expect(layout.backgroundGreen).toBeGreaterThanOrEqual(240);
  expect(layout.backgroundBlue).toBeGreaterThanOrEqual(240);
  expect(layout.backgroundAlpha).toBeGreaterThanOrEqual(0.9);
  expect(Number(layout.zIndex)).toBeGreaterThanOrEqual(90);
  expect(Number(layout.zIndex)).toBeLessThan(1000);
  expect(layout.contentPaddingBottom).toBeGreaterThanOrEqual(140);
  expect(layout.contentAnimation).toBe('none');
  expect(layout.wizardAnimation).toBe('none');
  expect(layout.transformedAncestors).toEqual([]);

  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.locator('.mobile-nav').getByRole('button', { name: 'Сервисы' }).click();
  await page.getByRole('button', { name: /Проверка фото/ }).click();
  await expect(page.locator('.bottom-action-bar')).toHaveCount(0,
    'Photo Checker shows its fixed action bar only after a file has been selected');
  await page.locator('.photo-dropzone input[type="file"]').setInputFiles({
    name: 'phase12-fixture.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7uoAAAAASUVORK5CYII=', 'base64'),
  });
  const photoActionBar = page.locator('.bottom-action-bar');
  await expect(photoActionBar).toBeVisible();
  await expect(photoActionBar).not.toHaveClass(/is-replace-only/);
  layout = await inspectFixedActionBar();
  expect(layout.position).toBe('fixed');
  expect(layout.backgroundRed).toBeGreaterThanOrEqual(240);
  expect(layout.backgroundGreen).toBeGreaterThanOrEqual(240);
  expect(layout.backgroundBlue).toBeGreaterThanOrEqual(240);
  expect(layout.backgroundAlpha).toBeGreaterThanOrEqual(0.9);
  expect(Number(layout.zIndex)).toBeGreaterThanOrEqual(90);
  expect(Number(layout.zIndex)).toBeLessThan(1000);
  expect(layout.contentPaddingBottom).toBeGreaterThanOrEqual(140);
  expect(layout.contentAnimation).toBe('none');
  expect(layout.wizardAnimation).toBe('none');
  expect(layout.transformedAncestors).toEqual([]);
});

test('Phase 13 Profile reset control stays in its four-column grid on narrow phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/profile');

  const controls = page.locator('.native-profile-reader-row .reader-setting-controls.compact');
  const reset = controls.getByRole('button', { name: 'Сбросить' });
  await expect(reset).toBeVisible();
  const layout = await controls.evaluate(element => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const resetBox = element.querySelector('.reader-reset').getBoundingClientRect();
    const buttons = [...element.querySelectorAll('button')].map(button => button.getBoundingClientRect());
    return {
      left: box.left,
      right: box.right,
      resetLeft: resetBox.left,
      resetRight: resetBox.right,
      resetWidth: resetBox.width,
      columns: style.gridTemplateColumns.split(' ').length,
      oneRow: Math.max(...buttons.map(button => button.top)) - Math.min(...buttons.map(button => button.top)) < 1,
    };
  });
  expect(layout.columns).toBe(4);
  expect(layout.oneRow).toBe(true);
  expect(layout.resetWidth).toBeGreaterThan(60);
  expect(layout.resetLeft).toBeGreaterThanOrEqual(layout.left - 1);
  expect(layout.resetRight).toBeLessThanOrEqual(layout.right + 1);
});

test('Phase 13 Preparation reminder uses the neutral native calendar icon', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  await page.locator('.mobile-nav button').filter({ hasText: 'Мой план' }).click();

  const icon = page.locator('.native-preparation-reminder .list-icon');
  await expect(icon).toBeVisible();
  const colors = await icon.evaluate(element => {
    const style = getComputedStyle(element);
    return { background: style.backgroundColor, color: style.color };
  });
  expect(colors.background).toBe('rgb(235, 240, 245)');
  expect(colors.color).toBe('rgb(0, 88, 221)');
});


test('Phase 14 Tools use native grouped rows and wizard actions yield to the mobile keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/tools');

  await expect(page.getByRole('heading', { name: 'Сервисы', exact: true })).toBeVisible();
  const serviceGroups = page.locator('.tools-service-section');
  await expect(serviceGroups).toHaveCount(2);
  await expect(serviceGroups.nth(0).locator('.tools-service-group-title')).toHaveText('ПРОВЕРКИ И ПОДГОТОВКА');
  await expect(serviceGroups.nth(1).locator('.tools-service-group-title')).toHaveText('ПОМОЩЬ И ОБНОВЛЕНИЯ');
  const serviceRows = page.locator('.tools-service-list > button.tools-service-item');
  await expect(serviceRows).toHaveCount(5);
  for (const title of ['Допуск к лотерее', 'Проверка фото', 'Документы', 'AI-помощник', 'Новости программы']) {
    await expect(serviceRows.filter({ hasText: title })).toHaveCount(1);
  }
  const note = page.locator('.tools-service-note');
  await expect(note).toBeVisible();
  await expect(note.locator('svg')).toHaveCount(0);

  await page.goto('/eligibility');
  const shell = page.locator('.native-app-shell');
  const actionBar = page.locator('.bottom-action-bar');
  await expect(actionBar).toBeVisible();
  await shell.evaluate(element => element.setAttribute('data-keyboard-open', 'true'));
  await expect(actionBar).toBeHidden();
  await shell.evaluate(element => element.removeAttribute('data-keyboard-open'));
  await expect(actionBar).toBeVisible();
});

test('My plan keeps the three phases readable on 320px and saves its confirmation number locally', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/preparation');
  const plan = page.locator('.preparation-plan');
  await expect(plan).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Мой план', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Сборка заявки' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.pp-step-row')).toHaveCount(5);
  const viewportFits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(viewportFits).toBe(true);

  const familyRow = page.locator('.pp-step-row').nth(2);
  await familyRow.locator('.pp-step-open').click();
  const familySheet = page.getByRole('dialog', { name: 'Аудит состава семьи' });
  await expect(familySheet).toBeVisible();
  await expect(familySheet.getByRole('button', { name: 'Подаю один(а)' })).toBeVisible();
  await expect(familySheet.getByRole('button', { name: 'Есть супруг(а) или дети' })).toBeVisible();
  await familySheet.getByRole('button', { name: 'Подаю один(а)' }).click();
  await familySheet.getByRole('button', { name: 'Готово' }).click();

  await page.getByRole('tab', { name: 'Подача и код' }).click();
  await expect(page.getByText('Таймер заполнения E-DV')).toBeVisible();
  await expect(page.getByText('Локальный сейф Confirmation Number')).toBeVisible();
  await expect(page.locator('.pp-submit-check')).toHaveCount(3);
  await page.locator('input[placeholder="YYYYXXXXXXXXXXXX"]').fill('20261O0DZWY3DOV9');
  await page.getByLabel('Last / Family Name').fill('IVANOV');
  await page.getByLabel('Year of Birth').fill('1998');
  await page.getByRole('button', { name: 'Сохранить на устройстве' }).click();
  await expect(page.locator('.pp-confirmation-saved')).toContainText('IVANOV');
  const savedLocally = await page.evaluate(() => JSON.parse(localStorage.getItem('dv-preparation-confirmation-v1') || 'null'));
  expect(savedLocally).toEqual({ code: '20261O0DZWY3DOV9', lastName: 'IVANOV', birthYear: '1998' });

  await page.getByRole('tab', { name: 'После отбора' }).click();
  await expect(page.getByText('Заполнить DS-260 для каждого заявителя на визу')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Документы · После отбора' })).toBeVisible();
});

