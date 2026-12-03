import { test, expect } from '@playwright/test';

test('home next-step action opens the relevant preparation task', async ({ page }) => {
  await page.goto('/');
  const journey = page.locator('.home-dashboard .personal-journey-card');
  await expect(journey).toBeVisible();
  await expect(journey.getByRole('progressbar', { name: 'Прогресс персонального маршрута' })).toBeVisible();
  await journey.getByRole('button', { name: /Начать проверку|Перейти к шагу|Открыть мой план/ }).click();
  await expect(page).toHaveURL(/\/(eligibility|preparation)$/);
});

test('mobile home uses a three-column Apple app grid and a floating glass dock', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.locator('.apple-home-header')).toBeVisible();
  await expect(page.locator('.topbar')).toBeHidden();
  const journey = page.locator('.hero-card.personal-journey-card');
  await expect(journey).toBeVisible();
  await expect(journey.locator('.home-focus-icon')).toHaveCount(0);

  const typography = await page.evaluate(() => {
    const greeting = document.querySelector('.apple-home-title');
    const card = document.querySelector('.hero-card.personal-journey-card');
    const fontSize = element => Number.parseFloat(getComputedStyle(element).fontSize);
    return {
      greeting: fontSize(greeting),
      subtitle: fontSize(document.querySelector('.apple-home-subtitle')),
      cardTitle: fontSize(card.querySelector('h2')),
      description: fontSize(card.querySelector(':scope > p')),
      action: fontSize(card.querySelector('.home-focus-button')),
      disclaimer: fontSize(document.querySelector('.apple-home-disclaimer')),
    };
  });
  expect(typography.greeting).toBeGreaterThanOrEqual(25);
  expect(typography.subtitle).toBeGreaterThanOrEqual(13);
  expect(typography.cardTitle).toBeGreaterThanOrEqual(21);
  expect(typography.description).toBeGreaterThanOrEqual(13);
  expect(typography.action).toBeGreaterThanOrEqual(14);
  expect(typography.disclaimer).toBeGreaterThanOrEqual(12);
  await expect(journey.locator('.home-focus-footnote')).toHaveCount(0);
  await expect(page.locator('.apple-home-disclaimer')).toHaveCount(1);

  const apps = page.locator('.ios-app-grid .ios-app-item');
  await expect(apps).toHaveCount(6);
  const grid = await page.locator('.ios-app-grid').evaluate(element => ({
    columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
    width: element.getBoundingClientRect().width,
    icons: [...element.querySelectorAll('.ios-app-icon')].map(icon => {
      const rect = icon.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
  }));
  expect(grid.columns).toBe(3);
  expect(grid.width).toBeGreaterThan(300);
  expect(grid.icons).toHaveLength(6);
  for (const icon of grid.icons) {
    expect(icon.width).toBeGreaterThanOrEqual(56);
    expect(icon.height).toBeGreaterThanOrEqual(56);
  }

  const dock = page.locator('.mobile-nav');
  await expect(dock).toBeVisible();
  const dockLayout = await dock.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const active = element.querySelector('button.active');
    return {
      position: style.position,
      bottom: window.innerHeight - rect.bottom,
      left: rect.left,
      right: window.innerWidth - rect.right,
      width: rect.width,
      height: rect.height,
      borderRadius: style.borderRadius,
      blur: style.backdropFilter,
      activeLabelOpacity: getComputedStyle(active.querySelector('small')).opacity,
      inactiveLabelOpacity: getComputedStyle(element.querySelector('button:not(.active) small')).opacity,
      activeAriaCurrent: active.getAttribute('aria-current'),
    };
  });
  expect(dockLayout.position).toBe('fixed');
  expect(Math.abs(dockLayout.bottom)).toBeLessThanOrEqual(1);
  expect(Math.abs(dockLayout.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(dockLayout.right)).toBeLessThanOrEqual(1);
  expect(dockLayout.width).toBeGreaterThanOrEqual(388);
  expect(dockLayout.height).toBeGreaterThanOrEqual(70);
  expect(dockLayout.borderRadius).toBe('0px');
  expect(dockLayout.blur).toContain('blur');
  expect(dockLayout.activeLabelOpacity).toBe('1');
  expect(dockLayout.inactiveLabelOpacity).toBe('1');
  expect(dockLayout.activeAriaCurrent).toBe('page');

  await apps.filter({ hasText: 'Фото' }).click();
  await expect(page).toHaveURL(/\/photo(?:\?.*)?$/);
  await expect(dock.getByRole('button', { name: 'Сервисы' })).toHaveAttribute('aria-current', 'page');
});

test('services page uses a large title, accessible rows and no duplicate topbar', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tools');

  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Сервисы', exact: true })).toBeVisible();

  const titleStyle = await page.locator('.wizard-header-native h2').evaluate(element => ({
    fontSize: getComputedStyle(element).fontSize,
    fontWeight: getComputedStyle(element).fontWeight,
    lineHeight: getComputedStyle(element).lineHeight,
  }));
  expect(titleStyle.fontSize).toBe('28px');
  expect(titleStyle.fontWeight).toBe('760');

  const rows = page.locator('.tools-service-list > button.tools-service-item');
  await expect(rows).toHaveCount(5);
  for (const title of ['Допуск к лотерее', 'Проверка фото', 'Документы', 'AI-помощник', 'Новости программы']) {
    await expect(rows.filter({ hasText: title })).toHaveCount(1);
  }

  const rowSemantics = await rows.first().evaluate(element => ({
    tagName: element.tagName,
    iconBackground: getComputedStyle(element.querySelector('.tools-service-icon')).backgroundImage,
    iconColor: getComputedStyle(element.querySelector('.tools-service-icon')).color,
    iconSize: element.querySelector('.tools-service-icon').getBoundingClientRect().width,
  }));
  expect(rowSemantics.tagName).toBe('BUTTON');
  expect(rowSemantics.iconBackground).toContain('linear-gradient');
  expect(rowSemantics.iconColor).toBe('rgb(255, 255, 255)');
  expect(rowSemantics.iconSize).toBe(40);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.topbar')).toHaveCount(0);
  await expect(page.locator('.mobile-nav').getByRole('button', { name: 'Мой план' })).toBeVisible();
  await rows.filter({ hasText: 'Проверка фото' }).click();
  await expect(page).toHaveURL(/\/photo(?:\?.*)?$/);
  await expect(page.locator('.mobile-nav').getByRole('button', { name: 'Сервисы' }))
    .toHaveAttribute('aria-current', 'page');
});

test('mobile preparation checklist keeps task text in a flexible column', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/preparation');

  const row = page.locator('.native-check-row').first();
  const mark = row.locator(':scope > .native-checkmark');
  const copy = row.locator(':scope > .native-check-copy');
  const tag = row.locator('.native-check-copy > .native-task-tag');

  await expect(row).toBeVisible();
  await expect(mark).toBeVisible();
  await expect(copy.locator('strong')).toContainText('Проверить предварительное соответствие');
  await expect(copy.locator('small')).toContainText('Страна допуска');
  await expect(tag).toContainText('Старт');

  const layout = await row.evaluate(element => {
    const copyElement = element.querySelector(':scope > .native-check-copy');
    const markElement = element.querySelector(':scope > .native-checkmark');
    const tagElement = copyElement.querySelector(':scope > .native-task-tag');
    const copyStyle = getComputedStyle(copyElement);
    return {
      rowWidth: element.getBoundingClientRect().width,
      copyWidth: copyElement.getBoundingClientRect().width,
      markWidth: markElement.getBoundingClientRect().width,
      tagWidth: tagElement.getBoundingClientRect().width,
      copyOverflowWrap: copyStyle.overflowWrap,
      copyWordBreak: copyStyle.wordBreak,
      rowDisplay: getComputedStyle(element).display,
      copyFlexGrow: copyStyle.flexGrow,
      copyMinWidth: copyStyle.minWidth,
    };
  });

  expect(layout.rowWidth).toBeGreaterThan(300);
  expect(layout.copyWidth).toBeGreaterThan(130);
  expect(layout.markWidth).toBeGreaterThanOrEqual(20);
  expect(layout.tagWidth).toBeGreaterThan(0);
  expect(layout.rowDisplay).toBe('flex');
  expect(layout.copyFlexGrow).toBe('1');
  expect(layout.copyMinWidth).toBe('0px');
  expect(layout.copyOverflowWrap).toBe('break-word');
  expect(layout.copyWordBreak).toBe('normal');
  await expect(row.locator('input[type="checkbox"]')).toBeAttached();
});

test('preparation plan updates journey progress after a local checklist action', async ({ page }) => {
  await page.goto('/preparation');
  const journey = page.locator('.native-preparation-page .hero-card.personal-journey-card');
  const progress = journey.getByRole('progressbar', { name: 'Прогресс персонального маршрута' });
  await expect(journey).toBeVisible();
  await expect(progress).toHaveAttribute('aria-valuenow', '0');

  const firstTask = page.locator('.check-row').first();
  await firstTask.click();
  await expect(firstTask.locator('input')).toBeChecked();
  await expect(progress).toHaveAttribute('aria-valuenow', '17');
  await expect(page.locator('.native-checklist-group')).toBeVisible();
  await expect(page.locator('.native-info-box.native-sync-box')).toContainText(/Без входа отметки действуют только в этой сессии/);
  await expect(page.getByText(/Откройте Mini App через Telegram/)).toBeVisible();
});

test('Winner Center keeps its access boundary for a guest', async ({ page }) => {
  await page.goto('/winner');
  await expect(page.getByRole('heading', { name: 'Winner Center доступен по тарифу Winner Plus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Посмотреть тарифы' })).toBeVisible();
  await expect(page.locator('.winner-tabs')).toHaveCount(0, 'Winner Plus tabs must not render for guests');
  await expect(page.getByRole('tablist')).toHaveCount(0);
});


test('Documents Vault separates entry data from the post-selection checklist and stores fields locally', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/documents');
  await expect(page.getByRole('heading', { name: 'Документы', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Для заявки' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: /Хранится только на устройстве/ })).toBeVisible();
  await expect(page.getByText('Фамилия · Last / Family Name')).toBeVisible();
  await expect(page.getByText('Имя · First Name')).toBeVisible();
  await expect(page.getByText('Сверка оригинала загранпаспорта')).toBeVisible();
  await page.getByRole('tab', { name: 'После отбора' }).click();
  await expect(page.getByText('Отмечено 0 из 8 пунктов')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Гражданские документы' })).toBeVisible();
  await expect(page.getByText('Справки и воинский учёт')).toBeVisible();
  await expect(page.getByText('Переводы на английский язык')).toBeVisible();
  await expect(page.getByText(/Нотариальное заверение не является универсальным требованием/)).toBeVisible();
});
test('AI assistant keeps Telegram auth and API-backed chat inside the native wrapper', async ({ page }) => {
  await page.goto('/assistant');
  await expect(page.getByRole('heading', { name: 'AI-помощник', exact: true })).toBeVisible();
  await expect(page.locator('.native-assistant-wrapper .dv-assistant-panel')).toBeVisible();
  await expect(page.locator('.dv-assistant-login')).toContainText(/Войдите через Telegram/);
  await expect(page.getByRole('button', { name: 'Отправить вопрос' })).toBeDisabled();
  await expect(page.locator('.dv-assistant-composer textarea')).toHaveAttribute('maxlength', '1800');
});

test('profile uses native settings groups and preserves account, privacy and quota controls', async ({ page }) => {
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Мой профиль', exact: true })).toBeVisible();
  await expect(page.locator('.native-profile-page .wizard-header-native')).toHaveCount(1);
  await expect(page.locator('.native-profile-page .native-profile-section-label').filter({ hasText: 'ПОДПИСКИ И ЛИМИТЫ' })).toHaveCount(1);
  const settingsSurface = await page.locator('.native-profile-page .native-list-group').first().evaluate(element => ({
    radius: getComputedStyle(element).borderRadius,
    shadow: getComputedStyle(element).boxShadow,
    titleSize: getComputedStyle(document.querySelector('.native-profile-page .wizard-header-native h2')).fontSize,
  }));
  expect(settingsSurface.radius).toBe('20px');
  expect(settingsSurface.shadow).toBe('none');
  expect(Number.parseFloat(settingsSurface.titleSize)).toBeGreaterThanOrEqual(34);
  await expect(page.locator('.native-profile-page .native-profile-signout')).toHaveCount(0);
  await expect(page.locator('.native-profile-page .native-profile-admin')).toHaveCount(0);
  const groupCount = await page.locator('.native-profile-page .native-list-group').count();
  expect(groupCount).toBeGreaterThan(2);
  await expect(page.getByRole('button', { name: /Войти через Telegram/ })).toBeVisible();
  await expect(page.locator('.native-profile-page')).toContainText('Уровень доступа');
  await expect(page.locator('.native-profile-page')).toContainText('Квота AI-помощника');
  await expect(page.locator('.native-profile-page')).toContainText('15 вопросов в сутки');
  await expect(page.locator('.reader-setting-controls')).toBeVisible();
  await expect(page.locator('.native-profile-page a[href="/privacy"]')).toBeVisible();
  await expect(page.locator('.native-profile-page a[href="/terms"]')).toBeVisible();
  await expect(page.locator('.native-profile-page a[href="https://t.me/dvn_support"]')).toContainText('Запрос на удаление аккаунта');
  await expect(page.locator('.native-profile-admin')).toHaveCount(0);
  await expect(page.locator('a[href="/admin/payments"]')).toHaveCount(0);
});

test('DV News uses native cards, cycle filter and official State Department links', async ({ page }) => {
  await page.goto('/news');
  await expect(page.getByRole('heading', { name: 'Новости DV', exact: true })).toBeVisible();
  await expect(page.locator('select.native-select')).toBeVisible();
  await expect(page.locator('.phase4-official-links .native-source-item')).toHaveCount(2);
  await expect(page.getByRole('link', { name: /Entrant Status Check/ })).toHaveAttribute('href', 'https://dvprogram.state.gov/');
  await expect(page.getByRole('link', { name: /Visa Bulletin/ })).toHaveAttribute('href', 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html');
  const cards = page.locator('.native-news-card');
  if (await cards.count()) {
    await expect(cards.first()).toBeVisible();
    await expect(cards.first().locator('.news-category-tag')).toBeVisible();
    await expect(cards.first().locator('.news-verification-footer')).toBeVisible();
  } else {
    await expect(page.getByRole('heading', { name: 'Пока нет публикаций' })).toBeVisible();
  }
});



test('Premium Center uses native subscription layout and does not expose purchases to guests', async ({ page }) => {
  await page.goto('/premium');
  await expect(page.getByRole('heading', { name: 'Управление доступом', exact: true })).toBeVisible();
  await expect(page.locator('.native-premium-center')).toBeVisible();
  await expect(page.locator('.native-premium-login')).toBeVisible();
  await expect(page.locator('.native-product-card')).toHaveCount(0);
  await expect(page.locator('.native-transactions-empty')).toContainText('История появится после входа через Telegram.');
  await expect(page.locator('.native-premium-terms input[type="checkbox"]')).toBeVisible();
});

test('Premium Library keeps access gating and the native guest lock state', async ({ page }) => {
  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'Библиотека', exact: true })).toBeVisible();
  await expect(page.locator('.native-library-locked-panel')).toBeVisible();
  await expect(page.locator('.native-library-locked-panel')).toContainText('Premium');
  await expect(page.locator('.native-search-bar')).toHaveCount(0);
  await expect(page.locator('.native-library-page .wizard-header-native')).toHaveCount(1);
  await expect(page.locator('.native-library-page .bottom-action-bar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'На главную', exact: true })).toHaveCount(0);
  await expect(page.locator('.native-app-shell > .main-area > .content-wrap')).toHaveClass(/has-mobile-nav-only/);
});

