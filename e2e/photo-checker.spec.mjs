test('Photo Checker prioritizes upload and keeps single and family modes distinct on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/photo');

  await expect(page.getByRole('heading', { name: 'Проверка фото' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Один человек' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Семья до 8' })).toHaveAttribute('aria-pressed', 'false');
  const uploadAction = page.getByText('Выбрать фотографию', { exact: true });
  await expect(uploadAction).toBeVisible();
  const uploadBounds = await uploadAction.boundingBox();
  expect(uploadBounds.y + uploadBounds.height).toBeLessThanOrEqual(844);
  await page.locator('.photo-page-settings > summary').click();
  const settingsPanel = page.locator('.photo-settings-sheet-content');
  await expect(settingsPanel).toBeVisible();
  await expect(page.locator('.photo-privacy-details')).toBeVisible();
  const aiSwitch = page.getByRole('switch', { name: 'Расширенный AI-анализ' });
  await expect(aiSwitch).toBeChecked();
  const visibleAiSwitch = page.locator('.photo-ai-consent-toggle .photo-ai-consent-switch');
  await expect(visibleAiSwitch).toBeVisible();
  await visibleAiSwitch.click();
  await expect(aiSwitch).not.toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('dv-photo-advanced-ai-preference-v1'))).toBe('disabled');
  await visibleAiSwitch.click();
  await expect(aiSwitch).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('dv-photo-advanced-ai-preference-v1'))).toBe('enabled');
  const switchBounds = await page.locator('.photo-ai-consent-switch').boundingBox();
  expect(switchBounds.width).toBeGreaterThanOrEqual(50);
  expect(switchBounds.height).toBeGreaterThanOrEqual(30);
  await settingsPanel.getByRole('button', { name: 'Закрыть' }).click();
  await expect(page.locator('.photo-page-settings')).not.toHaveJSProperty('open', true);

  await page.getByRole('button', { name: 'Семья до 8' }).click();
  await expect(page.getByRole('button', { name: 'Семья до 8' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.photo-batch-card')).toBeVisible();
  await expect(page.locator('.photo-dropzone')).toBeHidden();
  const terms = page.locator('.photo-family-hero .quick-purchase-terms');
  const purchaseButton = page.locator('.photo-family-hero .quick-purchase-button');
  await expect(terms).toBeVisible();
  await expect(purchaseButton).toBeVisible();
  const termsBounds = await terms.boundingBox();
  const purchaseBounds = await purchaseButton.boundingBox();
  expect(termsBounds.y + termsBounds.height).toBeLessThan(purchaseBounds.y);
  await expect(purchaseButton).toBeDisabled();
  await expect(page.locator('.photo-family-hero .quick-purchase-product-copy small')).toContainText('Разовая оплата');
});

import { test, expect } from '@playwright/test';

async function waitForPhotoResultWithDiagnostics(page, scenario) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => pageErrors.push(error?.stack || error?.message || String(error)));
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  try {
    await expect(page.locator('.photo-result-overview')).toBeVisible({ timeout: 20000 });
  } catch (error) {
    const debug = {
      scenario,
      url: page.url(),
      isClosed: page.isClosed(),
      pageErrors,
      consoleErrors,
      body: await page.locator('body').innerText({ timeout: 1000 }).catch(() => '<body unavailable>'),
      progress: await page.locator('[aria-label="Стадия AI-анализа"]').innerText({ timeout: 1000 }).catch(() => null),
      uploadInputCount: await page.locator('.photo-dropzone input[type="file"]').count().catch(() => -1),
    };
    console.log('PHOTO RESULT DEBUG ' + JSON.stringify(debug));
    throw error;
  }
}

test('Photo Check Sheet runs a real local scan and displays the one-time 149 Stars export', async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/photo');

  const launcher = page.locator('.photo-check-open-trigger');
  await expect(launcher).toBeVisible();
  await launcher.click();

  const dialog = page.getByRole('dialog', { name: 'Photo Check' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Проверка и подготовка одного фото для анкеты DV');
  await expect(dialog.getByRole('button', { name: 'Выбрать фотографию' })).toBeVisible();

  const imageBytes = await makeImageFile(page, 'image/png');
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'photo-check-test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(imageBytes),
  });

  await expect(dialog.getByText('ПРОВЕРКА В ПРОЦЕССЕ')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Результаты анализа' })).toBeVisible({ timeout: 25_000 });
  await expect(dialog).toContainText('149 Telegram Stars');
  await expect(dialog).toContainText('Один готовый JPEG');
  await expect(dialog).toContainText('Ретушь лица и замена фона не выполняются');
  await expect(dialog).toContainText('240 000 байт');
  const checkoutButton = dialog.getByRole('button', { name: process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED === 'true' ? 'Разблокировать экспорт · 149 ⭐' : 'Оплата временно отключена' });
  await expect(checkoutButton).toBeVisible();
  if (process.env.NEXT_PUBLIC_TELEGRAM_STARS_ENABLED !== 'true') await expect(checkoutButton).toBeDisabled();
});

async function makeImageFile(page, mimeType) {
  return page.evaluate(async (type) => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 800;
    const context = canvas.getContext('2d');
    context.fillStyle = '#f4f4f4';
    context.fillRect(0, 0, 600, 800);
    context.fillStyle = '#111111';
    context.fillRect(270, 290, 60, 220);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Canvas export failed')), type, 0.92);
    });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, mimeType);
}

test('Photo Checker trusts file signatures and keeps diagnostics behind the detailed report', async ({ page }) => {
  // This scenario covers upload, settings, disclosures, crop controls and replacement on mobile.
  test.setTimeout(90_000);
  page.setDefaultTimeout(7000);
  const checkpoint = label => console.log('PHOTO E2E CHECKPOINT: ' + label);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/photo');

  const upload = page.locator('.photo-dropzone input[type="file"]');
  await expect(upload).toBeAttached();
  const pngBytes = await makeImageFile(page, 'image/png');
  await upload.setInputFiles({
    name: 'portrait.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(pngBytes),
  });

  // Local decoding and AI checks finish before the result view appears; allow the full analysis window.
  await waitForPhotoResultWithDiagnostics(page, 'signature-mismatch');
  checkpoint('result rendered');
  await expect(page.locator('.photo-preview-wrap img')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.photo-crop-stage')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.photo-result-guidance')).toBeVisible();
  await expect(page.locator('.apple-photo-result-screen')).toBeVisible();
  await expect(page.locator('.photo-result-sticky-action-bar')).toBeVisible();
  await expect(page.locator('.photo-result-sticky-action-bar button')).toHaveCount(2);
  await expect(page.locator('.photo-result-output-spec')).toContainText('JPEG 600 × 600 px');
  await expect(page.locator('.photo-result-output-spec')).toContainText('240 КБ');
  await expect(page.locator('.photo-result-purchase')).toBeVisible();
  await expect(page.locator('.photo-trust-stack')).toHaveCount(0);
  await expect(page.locator('.photo-result-checklist > .photo-result-checklist-rows > .photo-result-manual-row')).toHaveCount(4);
  await expect(page.locator('.photo-result-action-count')).toHaveText('0/4');
  await expect(page.locator('.photo-result-more-checks > summary')).toContainText('Все требования к внешнему виду (6)');
  await expect(page.locator('.photo-result-purchase')).toContainText('Проверить и подготовить · 149 ⭐');
  checkpoint('result assertions passed');

  await expect(page.locator('.photo-result-overview .photo-result-settings')).toHaveCount(0);
  const titleRow = page.locator('.photo-page-title-row');
  await expect(titleRow.getByRole('heading', { name: 'Проверка фото' })).toBeVisible();
  const settings = page.locator('.photo-page-settings');
  await expect(settings).toBeVisible();
  await settings.locator(':scope > summary').click();
  const settingsPanel = page.locator('.photo-settings-sheet-content');
  await expect(settingsPanel).toBeVisible();
  await expect(settingsPanel).toHaveAttribute('role', 'dialog');
  await expect(settingsPanel).toContainText('Конфиденциальность обработки');
  await expect(settingsPanel).toContainText('Расширенный AI-анализ');
  await expect(settingsPanel).toContainText('Требования и шаблон Госдепартамента');
  await expect(settingsPanel.locator('.photo-result-purchase-export')).toHaveCount(0);
  const settingsBounds = await settingsPanel.boundingBox();
  expect(Math.abs(settingsBounds.x)).toBeLessThanOrEqual(1);
  expect(settingsBounds.width).toBeGreaterThanOrEqual(389);
  expect(settingsBounds.y + settingsBounds.height).toBeGreaterThanOrEqual(843);
  await settingsPanel.getByRole('button', { name: 'Закрыть' }).click();
  await expect(settings).not.toHaveJSProperty('open', true);
  checkpoint('settings sheet opened and closed via its visible close action');

  const precision = page.locator('.photo-result-precision-panel');
  await precision.locator(':scope > summary').click();
  await expect(precision).toHaveJSProperty('open', true);
  const precisionLayout = await page.evaluate(() => {
    const actions = document.querySelector('.photo-result-preview-actions')?.getBoundingClientRect();
    const panel = document.querySelector('.photo-result-precision-panel')?.getBoundingClientRect();
    return { actionsWidth: actions?.width || 0, panelWidth: panel?.width || 0, offset: Math.abs((actions?.left || 0) - (panel?.left || 0)) };
  });
  expect(precisionLayout.panelWidth).toBeGreaterThanOrEqual(precisionLayout.actionsWidth - 1);
  expect(precisionLayout.offset).toBeLessThanOrEqual(1);
  await precision.locator(':scope > summary').click();
  checkpoint('precision disclosure passed');

  const automatedChecks = page.locator('.photo-result-automated-checks');
  await automatedChecks.locator(':scope > summary').click();
  await expect(automatedChecks).toHaveJSProperty('open', true);
  const automatedIndicator = await page.locator('.photo-result-disclosure-indicator').evaluate(
    element => getComputedStyle(element, '::before').content.replaceAll('"', '')
  );
  expect(automatedIndicator).toBe('−');
  await automatedChecks.locator(':scope > summary').click();
  checkpoint('automated checks disclosure passed');

  await page.locator('.photo-result-purchase').scrollIntoViewIfNeeded();
  await expect(page.locator('.photo-result-sticky-action-bar .btn-primary')).toHaveCount(0);
  await expect(page.locator('.photo-result-sticky-action-bar .btn-secondary')).toHaveCount(1);

  const resultOrder = await page.evaluate(() => {
    const root = document.querySelector('.apple-photo-result-screen');
    const preview = root?.querySelector('.photo-result-preview-card');
    const guidance = root?.querySelector('.photo-result-guidance');
    const purchase = root?.querySelector('.photo-result-purchase');
    return {
      display: root ? getComputedStyle(root).display : '',
      preview: preview ? Number(getComputedStyle(preview).order) : -1,
      guidance: guidance ? Number(getComputedStyle(guidance).order) : -1,
      purchase: purchase ? Number(getComputedStyle(purchase).order) : -1,
      previewBeforeChecklist: preview && guidance
        ? Boolean(preview.compareDocumentPosition(guidance) & Node.DOCUMENT_POSITION_FOLLOWING)
        : false,
    };
  });
  expect(resultOrder.display).toBe('flex');
  expect(resultOrder.preview).toBeLessThan(resultOrder.guidance);
  expect(resultOrder.guidance).toBeLessThan(resultOrder.purchase);
  expect(resultOrder.previewBeforeChecklist).toBe(true);
  checkpoint('sticky bar and result order passed');

  const gridToggle = page.getByRole('button', { name: 'Сетка проверки' });
  const cleanToggle = page.getByRole('button', { name: 'Чистый кадр' });
  await expect(gridToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(cleanToggle).toHaveAttribute('aria-pressed', 'false');
  const cropBounds = await page.locator('.photo-crop-stage').boundingBox();
  expect(cropBounds.width / cropBounds.height).toBeCloseTo(1, 2);
  await cleanToggle.click();
  await expect(cleanToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.photo-crop-guide-layer')).toHaveCount(0);
  await gridToggle.click();
  await expect(gridToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.photo-crop-guide-layer')).toBeVisible();
  checkpoint('crop toggles passed');

  const fullReport = page.locator('.photo-result-full-report');
  await expect(fullReport).toHaveJSProperty('open', false);
  await expect(page.locator('.photo-result-full-report .photo-result-file-meta')).toBeHidden();
  await fullReport.locator(':scope > summary').click();
  await expect(fullReport).toHaveJSProperty('open', true);
  await expect(page.locator('.photo-report-grabber')).toBeVisible();
  await expect(page.locator('.photo-ai-details')).toHaveCount(0);
  await expect(page.locator('.photo-report-ai-recommendations')).toHaveCount(1);
  const technicalDetails = page.locator('.photo-technical-details');
  await expect(technicalDetails).toHaveJSProperty('open', false);
  await technicalDetails.locator('summary').click();
  await expect(technicalDetails).toHaveJSProperty('open', true);
  await expect(page.locator('.photo-result-source-note')).toContainText('не означают, что готовый файл не соответствует требованиям');
  await expect(page.locator('.photo-result-file-meta')).toContainText('PNG');
  await expect(page.locator('.photo-result-file-meta')).toContainText('600 × 800 px');
  checkpoint('detailed report passed');

  await page.getByRole('button', { name: 'Заменить' }).click();
  checkpoint('replace action passed');
  const jpegBytes = await makeImageFile(page, 'image/jpeg');
  await page.locator('.photo-dropzone input[type="file"]').setInputFiles({
    name: 'portrait.png',
    mimeType: 'image/png',
    buffer: Buffer.from(jpegBytes),
  });
  await expect(page.locator('.photo-crop-stage')).toBeVisible();
  await expect(page.locator('.photo-result-overview')).toBeVisible();
  await expect(page.locator('.photo-result-output-spec')).toBeVisible();
  checkpoint('replacement upload passed');
});
test('high-resolution mobile uploads use a capped local inference copy and keep file metadata in the detailed report', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://cdn.jsdelivr.net/**', route => route.abort());
  await page.route('https://storage.googleapis.com/**', route => route.abort());
  await page.goto('/photo');

  await page.locator('.photo-page-settings > summary').click();
  await expect(page.locator('.photo-requirements-version-note'))
    .toContainText('Сверено 02.12.2026');
  await page.locator('.photo-settings-sheet-content').getByRole('button', { name: 'Закрыть' }).click();
  await expect(page.locator('.photo-page-settings')).not.toHaveJSProperty('open', true);
  await expect(page.locator('.photo-dropzone input[type="file"][capture]')).toHaveCount(0);
  await expect(page.locator('video')).toHaveCount(0);

  const largePng = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 2000;
    const context = canvas.getContext('2d');
    context.fillStyle = '#f4f4f4';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#111111';
    context.fillRect(1400, 600, 200, 700);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Canvas export failed')), 'image/png');
    });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  await page.locator('.photo-dropzone input[type="file"]').setInputFiles({
    name: 'large-portrait.png',
    mimeType: 'image/png',
    buffer: Buffer.from(largePng),
  });

  // Large originals may need longer local decode/inference; assert after processing is finished.
  await waitForPhotoResultWithDiagnostics(page, 'high-resolution');
  await expect(page.locator('.photo-crop-stage')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.photo-result-guidance')).toBeVisible();
  await expect(page.locator('.photo-result-preview-heading h3')).toHaveText('Предпросмотр фотографии');
  const resultLayout = await page.evaluate(() => {
    const preview = document.querySelector('.photo-result-preview-card');
    const guidance = document.querySelector('.photo-result-guidance');
    const summary = document.querySelector('.photo-result-overview-copy p');
    const previewDescription = document.querySelector('.photo-result-preview-heading p');
    const sizeBadge = document.querySelector('.photo-result-preview-size');
    const modeButtons = Array.from(document.querySelectorAll('.photo-preview-mode-toggle button'));
    return {
      previewBeforeChecklist: preview && guidance
        ? Boolean(preview.compareDocumentPosition(guidance) & Node.DOCUMENT_POSITION_FOLLOWING)
        : false,
      summaryFont: summary ? Number.parseFloat(getComputedStyle(summary).fontSize) : 0,
      previewFont: previewDescription ? Number.parseFloat(getComputedStyle(previewDescription).fontSize) : 0,
      resultOverflow: document.querySelector('.photo-result-screen')?.scrollWidth
        - document.querySelector('.photo-result-screen')?.clientWidth,
      toggleHeight: Math.min(...modeButtons.map(button => button.getBoundingClientRect().height)),
      toggleLabelsNoWrap: modeButtons.every(button => getComputedStyle(button).whiteSpace === 'nowrap'),
      sizeBadgeWhiteSpace: sizeBadge ? getComputedStyle(sizeBadge).whiteSpace : '',
      sizeBadgeFlexShrink: sizeBadge ? Number(getComputedStyle(sizeBadge).flexShrink) : -1,
      sizeBadgeNotClipped: sizeBadge ? sizeBadge.scrollWidth <= sizeBadge.clientWidth + 1 : false,
      stickyHeight: document.querySelector('.photo-result-sticky-action-bar')?.getBoundingClientRect().height || 0,
    };
  });
  expect(resultLayout.previewBeforeChecklist).toBe(true);
  expect(resultLayout.summaryFont).toBeGreaterThanOrEqual(12);
  expect(resultLayout.previewFont).toBeGreaterThanOrEqual(12);
  expect(resultLayout.resultOverflow).toBeLessThanOrEqual(1);
  expect(resultLayout.toggleHeight).toBeGreaterThanOrEqual(28);
  expect(resultLayout.toggleHeight).toBeLessThanOrEqual(36);
  expect(resultLayout.toggleLabelsNoWrap).toBe(true);
  expect(resultLayout.sizeBadgeWhiteSpace).toBe('nowrap');
  expect(resultLayout.sizeBadgeFlexShrink).toBe(0);
  expect(resultLayout.sizeBadgeNotClipped).toBe(true);
  expect(resultLayout.stickyHeight).toBeGreaterThanOrEqual(60);

  const fullReport = page.locator('.photo-result-full-report');
  await expect(fullReport).toHaveJSProperty('open', false);
  await fullReport.locator(':scope > summary').click();
  const technicalDetails = page.locator('.photo-technical-details');
  await technicalDetails.locator('summary').click();
  const fileMeta = page.locator('.photo-result-file-meta');
  await expect(fileMeta).toContainText('3000 × 2000 px');
  await expect(fileMeta).toContainText('AI-анализ: 2400 × 1600 px · уменьшенная копия');
  const cropBounds = await page.locator('.photo-crop-stage').boundingBox();
  expect(cropBounds.width / cropBounds.height).toBeCloseTo(1, 2);
});

test('family photo batch remains access-gated for guests', async ({ page }) => {
  await page.goto('/photo');
  await page.getByRole('button', { name: 'Семья до 8' }).click();
  const familyCard = page.locator('.photo-batch-card');
  await expect(familyCard).toBeVisible();
  await expect(familyCard).toContainText('Проверка всей семьи');
  await expect(familyCard.locator('input[type="file"][multiple]')).toHaveCount(0);
});


test('family member sheet uses a full-width preview, clean status row and hides the tab bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/photo');
  const metrics = await page.evaluate(() => {
    const root = document.createElement('section');
    root.className = 'apple-family-results';
    const wrapper = document.createElement('details');
    wrapper.className = 'apple-family-person-details';
    wrapper.open = true;
    const sheet = document.createElement('div');
    sheet.className = 'apple-family-person-body apple-family-results';
    const header = document.createElement('div');
    header.className = 'apple-family-sheet-header';
    const scroll = document.createElement('div');
    scroll.className = 'apple-family-person-scroll';
    const status = document.createElement('section');
    status.className = 'photo-family-member-overview is-warning';
    const icon = document.createElement('span');
    icon.className = 'photo-family-member-status-icon';
    const copy = document.createElement('div');
    copy.className = 'photo-family-member-status-copy';
    copy.innerHTML = '<h4>Есть замечания к кадру</h4><p>Проверьте рекомендацию ниже.</p>';
    status.append(icon, copy);
    const previewGrid = document.createElement('div');
    previewGrid.className = 'photo-family-preview-grid';
    const preview = document.createElement('figure');
    preview.className = 'photo-family-preview-item photo-family-member-preview';
    const frame = document.createElement('div');
    frame.className = 'photo-family-member-frame';
    preview.appendChild(frame);
    previewGrid.appendChild(preview);
    const previewActions = document.createElement('div');
    previewActions.className = 'photo-family-preview-actions';
    const autoCrop = document.createElement('button');
    autoCrop.className = 'photo-family-auto-crop';
    autoCrop.textContent = 'Автокадрирование';
    const precision = document.createElement('details');
    precision.className = 'photo-family-precision-panel';
    const precisionSummary = document.createElement('summary');
    const precisionLabel = document.createElement('span');
    precisionLabel.textContent = 'Точная подстройка';
    precisionSummary.appendChild(precisionLabel);
    precision.appendChild(precisionSummary);
    previewActions.append(autoCrop, precision);

    const manual = document.createElement('section');
    manual.className = 'photo-family-manual-review';
    const checklist = document.createElement('div');
    checklist.className = 'photo-family-checklist';
    const rows = [];
    for (let i = 0; i < 4; i += 1) {
      const label = document.createElement('label');
      label.textContent = 'Пункт ' + (i + 1);
      checklist.appendChild(label);
      rows.push(label);
    }
    manual.appendChild(checklist);
    const actions = document.createElement('div');
    actions.className = 'photo-family-card-actions';
    const prepare = document.createElement('button');
    prepare.className = 'photo-family-prepare-action';
    prepare.textContent = 'Подготовить и скачать фото';
    const replace = document.createElement('label');
    replace.className = 'photo-family-replace';
    replace.textContent = 'Заменить фото';
    const remove = document.createElement('button');
    remove.className = 'photo-family-danger-action';
    remove.textContent = 'Удалить участника';
    actions.append(prepare, replace, remove);
    scroll.append(status, previewGrid, previewActions, manual, actions);
    sheet.append(header, scroll);
    const layer = document.createElement('div');
    layer.className = 'apple-family-sheet-layer';
    const backdrop = document.createElement('button');
    backdrop.className = 'apple-family-sheet-backdrop';
    layer.append(backdrop, sheet);
    root.appendChild(wrapper);
    document.body.append(root, layer);

    const sheetStyle = getComputedStyle(sheet);
    const headerStyle = getComputedStyle(header);
    const scrollStyle = getComputedStyle(scroll);
    const actionsStyle = getComputedStyle(actions);
    const previewActionsStyle = getComputedStyle(previewActions);
    const autoCropBounds = autoCrop.getBoundingClientRect();
    const precisionSummaryBounds = precisionSummary.getBoundingClientRect();
    const precisionSummaryStyle = getComputedStyle(precisionSummary);
    const precisionClosedArrow = getComputedStyle(precisionSummary, '::after').content;
    precision.open = true;
    const precisionOpenArrow = getComputedStyle(precisionSummary, '::after').content;
    const statusStyle = getComputedStyle(status);
    const backdropStyle = getComputedStyle(backdrop);
    const previewGridStyle = getComputedStyle(previewGrid);
    const previewBounds = preview.getBoundingClientRect();
    const frameBounds = frame.getBoundingClientRect();
    const manualStyle = getComputedStyle(manual);
    const firstRowStyle = getComputedStyle(rows[0]);
    const secondRowStyle = getComputedStyle(rows[1]);
    const lastRowStyle = getComputedStyle(rows[3]);
    const nav = document.querySelector('.native-app-shell .mobile-nav');
    const result = {
      top: sheetStyle.top,
      bottom: sheetStyle.bottom,
      overflowY: scrollStyle.overflowY,
      headerPosition: headerStyle.position,
      headerTop: headerStyle.top,
      headerHeight: headerStyle.minHeight,
      headerZ: Number(headerStyle.zIndex),
      headerOutsideScroller: !scroll.contains(header),
      actionCount: actions.children.length,
      actionLayout: actionsStyle.display,
      primaryBackground: getComputedStyle(prepare).backgroundColor,
      secondaryBackground: getComputedStyle(replace).backgroundColor,
      destructiveColor: getComputedStyle(remove).color,
      previewColumns: previewGridStyle.gridTemplateColumns,
      previewWidth: previewBounds.width,
      frameWidth: frameBounds.width,
      frameHeight: frameBounds.height,
      statusDirection: statusStyle.flexDirection,
      statusAlign: statusStyle.alignItems,
      manualTopBorder: manualStyle.borderTopWidth,
      firstRowTopBorder: firstRowStyle.borderTopWidth,
      firstRowBottomBorder: firstRowStyle.borderBottomWidth,
      secondRowTopBorder: secondRowStyle.borderTopWidth,
      lastRowBottomBorder: lastRowStyle.borderBottomWidth,
      navVisibility: nav ? getComputedStyle(nav).visibility : 'missing',
      navPointerEvents: nav ? getComputedStyle(nav).pointerEvents : 'missing',
      left: sheetStyle.left,
      right: sheetStyle.right,
      width: sheetStyle.width,
      paddingBottom: Number.parseFloat(scrollStyle.paddingBottom),
      marginBottom: sheetStyle.marginBottom,
      borderBottomWidth: sheetStyle.borderBottomWidth,
      borderBottomLeftRadius: sheetStyle.borderBottomLeftRadius,
      boxSizing: sheetStyle.boxSizing,
      backdropBackground: backdropStyle.backgroundColor,
      backdropFilter: backdropStyle.backdropFilter || backdropStyle.webkitBackdropFilter,
      previewActionsDisplay: previewActionsStyle.display,
      previewActionsColumns: previewActionsStyle.gridTemplateColumns,
      autoCropHeight: autoCropBounds.height,
      precisionSummaryHeight: precisionSummaryBounds.height,
      precisionSummaryBackground: precisionSummaryStyle.backgroundColor,
      precisionSummaryRadius: precisionSummaryStyle.borderTopLeftRadius,
      precisionClosedArrow,
      precisionOpenArrow,
      checklistBorderTop: getComputedStyle(checklist).borderTopWidth,
      checklistBorderBottom: getComputedStyle(checklist).borderBottomWidth,
    };
    root.remove();
    layer.remove();
    return result;
  });
  expect(metrics.top).toMatch(/12px/);
  expect(metrics.bottom).toBe('0px');
  expect(metrics.overflowY).toBe('auto');
  expect(metrics.headerPosition).toBe('relative');
  expect(metrics.headerTop).toBe('0px');
  expect(metrics.headerHeight).toBe('56px');
  expect(metrics.headerZ).toBeGreaterThanOrEqual(2);
  expect(metrics.headerOutsideScroller).toBe(true);
  expect(metrics.actionCount).toBe(3);
  expect(metrics.actionLayout).toBe('grid');
  expect(metrics.primaryBackground).toBe('rgb(10, 132, 255)');
  expect(metrics.secondaryBackground).toBe('rgb(229, 229, 234)');
  expect(metrics.destructiveColor).toBe('rgb(255, 69, 58)');
  expect(metrics.previewWidth).toBeGreaterThanOrEqual(300);
  expect(metrics.frameWidth).toBeGreaterThanOrEqual(300);
  expect(metrics.frameHeight).toBeCloseTo(metrics.frameWidth, 1);
  expect(metrics.statusDirection).toBe('row');
  expect(['flex-start', 'flow-start']).toContain(metrics.statusAlign);
  expect(metrics.manualTopBorder).toBe('0px');
  expect(metrics.firstRowTopBorder).toBe('0px');
  expect(metrics.firstRowBottomBorder).toBe('0px');
  expect(metrics.secondRowTopBorder).toBe('1px');
  expect(metrics.lastRowBottomBorder).toBe('0px');
  expect(metrics.navVisibility).toBe('hidden');
  expect(metrics.navPointerEvents).toBe('none');
  expect(metrics.left).toBe('0px');
  expect(metrics.right).toBe('0px');
  expect(Number.parseFloat(metrics.width)).toBeGreaterThanOrEqual(390);
  expect(metrics.paddingBottom).toBeGreaterThanOrEqual(28);
  expect(metrics.marginBottom).toBe('0px');
  expect(metrics.borderBottomWidth).toBe('0px');
  expect(metrics.borderBottomLeftRadius).toBe('0px');
  expect(metrics.boxSizing).toBe('border-box');
  expect(metrics.backdropBackground).toContain('0.78');
  expect(metrics.backdropFilter).toContain('8px');
  expect(metrics.previewActionsDisplay).toBe('grid');
  const cropColumns = metrics.previewActionsColumns.split(' ').map(Number.parseFloat);
  expect(cropColumns).toHaveLength(2);
  expect(cropColumns[0] / cropColumns[1]).toBeCloseTo(1, 1);
  expect(metrics.autoCropHeight).toBeCloseTo(42, 0);
  expect(metrics.precisionSummaryHeight).toBeCloseTo(42, 0);
  expect(metrics.precisionSummaryBackground).not.toBe('rgba(0, 0, 0, 0)');
  expect(metrics.precisionSummaryRadius).toBe('12px');
  expect(metrics.precisionClosedArrow).toContain('⌄');
  expect(metrics.precisionOpenArrow).toContain('⌃');
  expect(metrics.checklistBorderTop).toBe('0px');
  expect(metrics.checklistBorderBottom).toBe('0px');
});
