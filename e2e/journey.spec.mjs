import { test, expect } from '@playwright/test';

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

