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

test('mobile preparation pipeline keeps each step label in a flexible column', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/preparation');

  const row = page.locator('.preparation-plan .pp-step-row').first();
  const open = row.locator('.pp-step-open');
  const copy = open.locator('.pp-step-copy');
  const indicator = row.locator('.pp-step-indicator');
  await expect(row).toBeVisible();
  await expect(copy.locator('strong')).toContainText('Право на участие и страна приписки');
  await expect(indicator).toBeVisible();
  const passportStep = page.locator('.preparation-plan .pp-step-row').nth(1);
  await expect(passportStep.locator('.pp-step-copy strong')).toHaveText('Паспорт и написание ФИО латиницей');
  await expect(passportStep.locator('.pp-step-copy')).not.toContainText(/скан/i);

  const layout = await row.evaluate(element => {
    const action = element.querySelector('.pp-step-open');
    const copyElement = element.querySelector('.pp-step-copy');
    return {
      rowWidth: element.getBoundingClientRect().width,
      actionWidth: action.getBoundingClientRect().width,
      copyWidth: copyElement.getBoundingClientRect().width,
      actionFlex: getComputedStyle(action).flex,
      actionMinWidth: getComputedStyle(action).minWidth,
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    };
  });
  expect(layout.rowWidth).toBeGreaterThan(280);
  expect(layout.actionWidth).toBeGreaterThan(220);
  expect(layout.copyWidth).toBeGreaterThan(170);
  expect(layout.actionMinWidth).toBe('0px');
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewportWidth);
});

test('regional $1 payment guide stays disabled until a real destination is configured', async ({ page }) => {
  await page.goto('/preparation');
  const paymentStep = page.locator('.preparation-plan .pp-step-row').nth(4);
  const guideButton = paymentStep.getByRole('button', { name: /Как оплатить \$1 из РФ и СНГ/ });
  await expect(guideButton).toBeDisabled();
  await expect(guideButton).not.toHaveAttribute('href', /.+/);
  await expect(paymentStep.getByRole('link', { name: 'Официальный сайт E-DV ↗' })).toHaveAttribute('href', 'https://dvprogram.state.gov/');
  await expect(page.locator('#pp-payment-guide-status')).toContainText('Памятка готовится');
});

test('preparation family audit updates the five-step readiness tracker', async ({ page }) => {
  await page.goto('/preparation');
  await expect(page.locator('.pp-step-row')).toHaveCount(5);
  await expect(page.locator('.pp-progress-track')).toHaveAttribute('aria-valuenow', '0');

  const familyRow = page.locator('.pp-step-row').nth(2);
  await familyRow.locator('.pp-step-open').click();
  const sheet = page.getByRole('dialog', { name: 'Аудит состава семьи' });
  await expect(sheet).toBeVisible();
  await expect(page.locator('.mobile-nav')).toBeHidden();

  await sheet.getByRole('button', { name: 'Есть супруг(а) или дети' }).click();
  const familyChecks = sheet.locator('.pp-family-confirmations input');
  await expect(familyChecks).toHaveCount(3);
  await expect(familyChecks.nth(0)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(familyChecks.nth(1)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const checkboxBorder = await familyChecks.nth(0).evaluate(element => getComputedStyle(element).border);
  expect(checkboxBorder).toContain('rgba(255, 255, 255, 0.28)');

  await sheet.getByRole('button', { name: 'Подаю один(а)' }).click();
  await sheet.getByRole('button', { name: 'Подтвердить и закрыть' }).click();

  await expect(familyRow).toContainText('Только заявитель · Состав подтверждён');
  await expect(page.locator('.pp-progress-track')).toHaveAttribute('aria-valuenow', '20');
});

test('Winner Plus keeps its access boundary for a guest', async ({ page }) => {
  await page.goto('/winner');
  await expect(page.getByRole('heading', { name: 'Расширенный маршрут доступен по тарифу Winner Plus' })).toBeVisible();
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

test('Profile uses the new tariff hub, single-cycle context and account controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/profile');

  await expect(page.getByRole('heading', { name: 'Профиль', exact: true })).toBeVisible();
  await expect(page.locator('.profile-v2-login-card')).toBeVisible();
  await expect(page.locator('.profile-v2-login-card')).toContainText('Войти через Telegram');
  await expect(page.locator('.profile-v2-user-card')).toHaveCount(0);

  const plan = page.locator('.profile-v2-plan-card');
  await expect(plan).toBeVisible();
  await expect(plan).toContainText('Базовый');
  await expect(plan).toContainText('AI-помощник');
  await expect(plan).toContainText('До 2 вопросов в сутки');
  await expect(plan).toContainText('Проверка фото');
  await expect(plan.getByRole('button', { name: 'Открыть семейный доступ и Pro' })).toBeVisible();
  await expect(plan.locator('.profile-v2-badge.is-free')).toHaveText('Базовый');
  await expect(plan.locator('.profile-v2-metric-action')).toHaveCount(2);
  await expect(plan.getByRole('button', { name: 'Открыть проверку фото' })).toBeVisible();
  await expect(plan.locator('.profile-v2-metric-icon--ai')).toHaveCSS('color', 'rgb(10, 132, 255)');
  await expect(plan.locator('.profile-v2-metric-icon--photo')).toHaveCSS('color', 'rgb(191, 90, 242)');

  await expect(page.locator('.profile-v2-journey-card')).toBeVisible();
  await expect(page.locator('.profile-v2-journey-card')).toContainText('Сборка заявки · DV-2027');
  await expect(page.locator('.profile-v2-journey-card [role="progressbar"]')).toBeVisible();
  await expect(page.locator('.profile-v2-journey-icon')).toHaveCSS('color', 'rgb(10, 132, 255)');

  const settings = page.locator('.profile-v2-group').nth(0);
  await expect(settings).not.toContainText('Программный цикл по умолчанию');
  await expect(settings.locator('select')).toHaveCount(0);
  await expect(settings).toContainText('Напоминания о важных датах');
  await expect(settings.locator('input[type="checkbox"]')).toBeVisible();
  await expect(settings).toContainText('Сейф и кэш');

  await expect(page.locator('.profile-v2-support-link')).toContainText('Написать в поддержку');
  await expect(page.locator('.profile-v2-support-link .profile-v2-row-icon svg')).toBeVisible();
  await expect(page.locator('.profile-v2-row[href="/privacy"]')).toBeVisible();
  await expect(page.locator('.profile-v2-row[href="/terms"]')).toBeVisible();
  await expect(page.locator('.profile-v2-signout')).toHaveCount(0);
  await expect(page.locator('.profile-v2-admin')).toHaveCount(0);
  await expect(page.locator('.profile-v2-footer')).toContainText('Версия 1.0');

  await settings.getByRole('button', { name: 'Сейф и кэш' }).click();
  const vaultDialog = page.getByRole('dialog', { name: 'Очистить локальный сейф?' });
  await expect(vaultDialog).toBeVisible();
  await expect(vaultDialog).toContainText('Облачный прогресс плана сохранится');
  await expect(vaultDialog.getByRole('button', { name: 'Отмена' })).toBeVisible();
  await expect(vaultDialog.getByRole('button', { name: 'Очистить данные' })).toBeVisible();

  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.viewportWidth);
});


test('DV-2027 is the only active cycle across Eligibility, AI assistant and News', async ({ page }) => {
  await page.goto('/eligibility');
  await expect(page.getByRole('heading', { name: 'Допуск к лотерее' })).toBeVisible();
  await expect(page.getByText('Программный цикл DV')).toHaveCount(0);
  await expect(page.locator('.eligibility-select-wrap select.native-select').first()).toHaveValue('');

  await page.goto('/assistant');
  await expect(page.locator('.dv-assistant-cycle-control')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Почему сейчас DV-2027, а не DV-2028/ })).toBeVisible();

  await page.goto('/news');
  await expect(page.locator('.phase4-news-filter')).toHaveCount(0);
  await expect(page.locator('select.native-select')).toHaveCount(0);
});

test('DV News uses native cards for the active cycle and official State Department links', async ({ page }) => {
  await page.goto('/news');
  await expect(page.getByRole('heading', { name: 'Новости DV', exact: true })).toBeVisible();
  await expect(page.locator('.phase4-news-filter')).toHaveCount(0);
  await expect(page.locator('select.native-select')).toHaveCount(0);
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

