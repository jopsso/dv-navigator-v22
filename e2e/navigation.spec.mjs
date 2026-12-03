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

test('Preparation removes the redundant home action, matches the Home Apple hero card, and keeps readable accessible Reminders checkboxes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');

  const homeHero = page.locator('.apple-home .hero-card.personal-journey-card');
  await expect(homeHero).toBeVisible();
  const readHeroStyle = element => {
    const card = getComputedStyle(element);
    const title = getComputedStyle(element.querySelector('h2'));
    const description = getComputedStyle(element.querySelector('p'));
    return {
      backgroundImage: card.backgroundImage,
      boxShadow: card.boxShadow,
      titleColor: title.color,
      descriptionColor: description.color,
    };
  };
  const homeHeroStyle = await homeHero.evaluate(readHeroStyle);

  await page.goto('/preparation');
  await expect(page.getByRole('heading', { name: 'План подготовки', exact: true })).toBeVisible();

  const preparationHero = page.locator('.native-preparation-page .hero-card.personal-journey-card');
  await expect(preparationHero).toBeVisible();
  expect(await preparationHero.evaluate(readHeroStyle)).toEqual(homeHeroStyle);
  await expect(preparationHero.locator('.hero-card-art')).toHaveCount(1);
  await expect(preparationHero.locator('.home-focus-icon')).toHaveCount(0);
  await expect(preparationHero.locator('h2')).toHaveCount(1);
  await expect(page.locator('.native-preparation-page h3').filter({ hasText: 'Ваш маршрут' })).toHaveCount(0);
  await expect(page.locator('.bottom-action-bar')).toHaveCount(0);
  await expect(page.locator('.content-wrap')).toHaveClass(/has-mobile-nav-only/);
  await expect(page.locator('.mobile-nav')).toBeVisible();
  await expect(page.locator('.mobile-nav').getByRole('button', { name: 'Мой план' }))
    .toHaveAttribute('aria-current', 'page');

  const rows = page.locator('.native-preparation-page .native-check-row');
  await expect(rows).toHaveCount(6);
  const first = rows.first();
  const checkbox = first.locator('input[type="checkbox"]');
  const mark = first.locator('.native-checkmark');
  const copy = first.locator('.native-check-copy');
  const title = copy.locator('strong');
  const detail = copy.locator('small');

  const layout = await first.evaluate(element => {
    const check = element.querySelector('.native-checkmark');
    const text = element.querySelector('.native-check-copy');
    const titleElement = text.querySelector('strong');
    const detailElement = text.querySelector('small');
    const wordRectCounts = node => {
      const textNode = node.firstChild;
      if (!textNode) return [];
      return [...node.textContent.matchAll(/\S+/g)].map(match => {
        const range = document.createRange();
        range.setStart(textNode, match.index);
        range.setEnd(textNode, match.index + match[0].length);
        return range.getClientRects().length;
      });
    };
    return {
      rowDisplay: getComputedStyle(element).display,
      markWidth: check.offsetWidth,
      markHeight: check.offsetHeight,
      markRadius: getComputedStyle(check).borderRadius,
      copyFlexGrow: getComputedStyle(text).flexGrow,
      copyMinWidth: getComputedStyle(text).minWidth,
      titleWordBreak: getComputedStyle(titleElement).wordBreak,
      detailWordBreak: getComputedStyle(detailElement).wordBreak,
      titleWordRectCounts: wordRectCounts(titleElement),
      detailWordRectCounts: wordRectCounts(detailElement),
      copyOverflow: text.scrollWidth > text.clientWidth + 1,
    };
  });

  expect(layout.rowDisplay).toBe('flex');
  expect(layout.markWidth).toBe(26);
  expect(layout.markHeight).toBe(26);
  expect(layout.markRadius).toBe('50%');
  expect(layout.copyFlexGrow).toBe('1');
  expect(layout.copyMinWidth).toBe('0px');
  expect(layout.titleWordBreak).toBe('normal');
  expect(layout.detailWordBreak).toBe('normal');
  expect(layout.titleWordRectCounts.every(count => count === 1)).toBe(true);
  expect(layout.detailWordRectCounts.every(count => count === 1)).toBe(true);
  expect(layout.copyOverflow).toBe(false);

  await first.click();
  await expect(checkbox).toBeChecked();
  await expect(first).toHaveClass(/checked/);
  await expect(title).toHaveCSS('text-decoration-line', 'line-through');
  await expect(copy).toHaveCSS('opacity', '0.62');
  await expect(mark).toHaveCSS('border-radius', '50%');

  await first.click();
  await expect(checkbox).not.toBeChecked();
  await expect(first).not.toHaveClass(/checked/);
  await expect(title).toHaveCSS('text-decoration-line', 'none');

  await expect(rows.last().locator('.native-task-tag')).toBeVisible();
  await expect(rows.last().locator('.native-check-copy .native-task-tag')).toHaveCount(1);

  const winnerLink = page.getByRole('button', { name: /Открыть Winner Center/ });
  await expect(winnerLink).toBeVisible();
  await winnerLink.click();
  await expect(page).toHaveURL(/winner$/);
});
