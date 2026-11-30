import { test, expect } from '@playwright/test';

test('home next-step action opens the relevant preparation task', async ({ page }) => {
  await page.goto('/');
  const journey = page.locator('.home-dashboard .personal-journey-card');
  await expect(journey).toBeVisible();
  await expect(journey.getByRole('progressbar', { name: 'Прогресс персонального маршрута' })).toBeVisible();
  await journey.getByRole('button', { name: /Перейти к шагу|Открыть мой план/ }).click();
  await expect(page).toHaveURL(/\/(eligibility|preparation)$/);
});

test('mobile home tools use a full-width horizontal carousel track', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const section = page.locator('.bento-carousel-section');
  const header = section.locator('.bento-carousel-header');
  const wrapper = section.locator('.bento-carousel-wrapper');
  const track = wrapper.locator('.bento-carousel-track');
  const cards = track.locator('.bento-carousel-card');

  await expect(section).toBeVisible();
  await expect(header.getByRole('heading', { name: 'Другие инструменты' })).toBeVisible();
  await expect(cards).toHaveCount(4);
  const layout = await wrapper.evaluate(element => {
    const trackElement = element.querySelector('.bento-carousel-track');
    const card = trackElement?.querySelector('.bento-carousel-card');
    const headerElement = element.parentElement.querySelector('.bento-carousel-header');
    const sectionElement = element.parentElement;
    const wrapperRect = element.getBoundingClientRect();
    const headerRect = headerElement.getBoundingClientRect();
    const sectionRect = sectionElement.getBoundingClientRect();
    return {
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      trackDisplay: getComputedStyle(trackElement).display,
      scrollSnapType: getComputedStyle(element).scrollSnapType,
      cardWidth: card?.getBoundingClientRect().width || 0,
      headerLeft: headerRect.left,
      sectionLeft: sectionRect.left,
      wrapperLeft: wrapperRect.left,
      gridColumn: getComputedStyle(sectionElement).gridColumn,
    };
  });

  expect(layout.trackDisplay).toBe('flex');
  expect(layout.scrollSnapType).toContain('x');
  expect(layout.scrollWidth).toBeGreaterThan(layout.clientWidth + 100);
  expect(layout.cardWidth).toBeGreaterThan(200);
  expect(Math.abs(layout.headerLeft - layout.sectionLeft)).toBeLessThan(3);
  expect(layout.gridColumn).toContain('span');
});

test('mobile preparation checklist gives task text a real grid column', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/preparation');

  const row = page.locator('.native-check-row').first();
  const mark = row.locator(':scope > .native-checkmark');
  const copy = row.locator(':scope > .native-check-copy');
  const tag = row.locator(':scope > .native-task-tag');

  await expect(row).toBeVisible();
  await expect(mark).toBeVisible();
  await expect(copy.locator('strong')).toContainText('Проверить предварительное соответствие');
  await expect(copy.locator('small')).toContainText('Страна допуска');
  await expect(tag).toContainText('Старт');

  const layout = await row.evaluate(element => {
    const copyElement = element.querySelector(':scope > .native-check-copy');
    const markElement = element.querySelector(':scope > .native-checkmark');
    const tagElement = element.querySelector(':scope > .native-task-tag');
    const copyStyle = getComputedStyle(copyElement);
    return {
      rowWidth: element.getBoundingClientRect().width,
      copyWidth: copyElement.getBoundingClientRect().width,
      markWidth: markElement.getBoundingClientRect().width,
      tagWidth: tagElement.getBoundingClientRect().width,
      copyOverflowWrap: copyStyle.overflowWrap,
      copyWordBreak: copyStyle.wordBreak,
      gridColumns: getComputedStyle(element).gridTemplateColumns,
    };
  });

  expect(layout.rowWidth).toBeGreaterThan(300);
  expect(layout.copyWidth).toBeGreaterThan(130);
  expect(layout.markWidth).toBeGreaterThanOrEqual(20);
  expect(layout.tagWidth).toBeGreaterThan(0);
  expect(layout.copyOverflowWrap).toBe('break-word');
  expect(layout.copyWordBreak).toBe('normal');
  await expect(row.locator('input[type="checkbox"]')).toBeVisible({ visible: false });
});

test('preparation plan updates journey progress after a local checklist action', async ({ page }) => {
  await page.goto('/preparation');
  const journey = page.locator('.plan-journey-card');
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


test('document checker validates file signatures locally and exposes the personal checklist', async ({ page }) => {
  await page.goto('/documents');
  await expect(page.getByRole('heading', { name: 'Проверка и подготовка документов' })).toBeVisible();
  await expect(page.locator('.native-document-wrapper')).toBeVisible();
  await expect(page.locator('.native-document-wrapper .document-checker-card')).toBeVisible();
  await expect(page.locator('.native-document-wrapper .document-checklist-card')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Личный список подготовки' })).toBeVisible();

  const fileInput = page.locator('.document-file-picker input[type="file"]');
  await fileInput.setInputFiles({
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\nLocal test only'),
  });
  await expect(page.getByText('PDF · базовая проверка пройдена')).toBeVisible();
  await expect(page.getByText(/не проверяет подлинность документа/)).toBeVisible();
});

test('AI assistant keeps Telegram auth and API-backed chat inside the native wrapper', async ({ page }) => {
  await page.goto('/assistant');
  await expect(page.getByRole('heading', { name: 'AI-помощник', exact: true })).toBeVisible();
  await expect(page.locator('.native-assistant-wrapper .dv-assistant-panel')).toBeVisible();
  await expect(page.locator('.dv-assistant-login')).toContainText(/Войдите через Telegram/);
  await expect(page.getByRole('button', { name: 'Задать вопрос' })).toBeDisabled();
  await expect(page.locator('.dv-assistant-form textarea')).toHaveAttribute('maxlength', '1800');
});

test('profile uses native settings groups and preserves account, privacy and quota controls', async ({ page }) => {
  await page.goto('/profile');
  await expect(page.getByRole('heading', { name: 'Профиль', exact: true })).toBeVisible();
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
});

