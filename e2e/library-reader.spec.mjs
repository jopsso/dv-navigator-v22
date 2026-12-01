import { test, expect } from '@playwright/test';

const DARK = {
  black: 'rgb(0, 0, 0)',
  surface: 'rgb(28, 28, 30)',
  input: 'rgb(44, 44, 46)',
  white: 'rgb(255, 255, 255)',
};

const ARTICLE_FIXTURE = [
  '<main id="top" class="guide-reader-page" style="--guide-font-size:18px">',
  '<div class="guide-reading-progress-top"><span style="width:42%"></span></div>',
  '<header class="guide-reader-toolbar guide-reader-toolbar--compact"><a class="guide-reader-back">← Библиотека</a><div class="guide-reader-toolbar-actions"><div class="guide-font-controls"><button>A−</button><span>18px</span><button>A+</button></div></div></header>',
  '<article class="guide-reader-article">',
  '<div class="guide-reader-kicker">DV NAVIGATOR LIBRARY · 01 · ДОКУМЕНТЫ</div>',
  '<h1>Полное руководство по документам DV</h1>',
  '<p class="guide-reader-summary">Как составить персональную папку документов и сверить требования.</p>',
  '<div class="guide-reader-meta"><span>◷ 12 мин. чтения</span><span>Проверено 27.11.2026</span><span>Руководство 1 из 4</span></div>',
  '<details open class="guide-reader-notice"><summary class="guide-reader-notice-toggle"><strong>Важное обновление по выдаче DV-виз</strong><span>Подробнее ⌄</span></summary><div class="guide-reader-notice-content"><p>Проверьте официальное уведомление перед расходами.</p><small>Проверено · <a href="https://travel.state.gov">Официальное уведомление ↗</a></small></div></details>',
  '<div class="guide-reader-actions-row"><button class="guide-toc-trigger">☷ Оглавление <span>1/5</span></button><button class="guide-continue-button">Перейти к закладке ↓</button></div>',
  '<nav class="guide-reader-toc"><strong>Содержание руководства</strong><button class="active"><span>01</span>Сначала определите, какие документы нужны именно вам</button><button><span>02</span>Свидетельство о рождении</button></nav>',
  '<section class="guide-checklist guide-checklist--modern"><div class="guide-checklist-heading"><div><span class="guide-reader-kicker">ПЕРСОНАЛЬНАЯ ПОДГОТОВКА</span><h2>Мой чек-лист</h2></div><strong>2/5</strong></div><div class="guide-checklist-track"><span style="width:40%"></span></div><p class="guide-checklist-help">Отмечайте выполненные пункты.</p><div class="guide-checklist-items"><label class="guide-checklist-item is-done"><input type="checkbox" checked><span>Проверьте требования по стране.</span></label><label class="guide-checklist-item"><input type="checkbox"><span>Подготовьте оригиналы документов.</span></label></div></section>',
  '<div class="guide-reader-chapters"><section class="guide-reader-chapter" data-guide-section><div class="guide-chapter-number">ГЛАВА 01</div><h2>Сначала определите, какие документы нужны именно вам</h2><p>Универсального одинакового набора для всех стран нет. Перечень зависит от вашей семейной истории и требований консульства.</p><p>Откройте <a href="https://travel.state.gov">официальную таблицу Госдепартамента</a> и сверьте требования.</p><ul><li>Сделайте отдельную строку для каждого заявителя.</li><li>Запишите, где документ выдаётся и нужен ли перевод.</li></ul><aside class="guide-reader-callout warning"><strong>Важно о KCC</strong><p>Следуйте конкретным официальным инструкциям.</p></aside><button class="guide-chapter-top">↑ К началу руководства</button></section></div>',
  '<section class="guide-reader-sources-panel"><span class="guide-reader-kicker">ПЕРВОИСТОЧНИКИ</span><h2>Официальные материалы</h2><p>Сверяйте требования с актуальными инструкциями.</p><a href="https://travel.state.gov">Госдепартамент <span>↗</span></a></section>',
  '<aside class="guide-reader-disclaimer">Это информационный материал, а не юридическая консультация.</aside>',
  '<section class="guide-reader-finish"><span class="guide-reader-kicker">ВАШ ПРОГРЕСС</span><h2>Закончили чтение?</h2><p>Отметка сохраняется на этом устройстве.</p><div class="guide-reader-finish-actions"><button class="guide-bookmark-button">Сохранить место</button><button class="guide-print-button">Сохранить PDF</button></div><button class="guide-reader-primary is-complete">✓ Прочитано</button></section>',
  '<nav class="guide-reader-next-prev"><a><small>← Предыдущее</small><strong>Предыдущее руководство</strong></a><a><small>Следующее →</small><strong>Следующее руководство</strong></a></nav>',
  '</article><a class="guide-reader-floating-top" href="#top">↑</a></main>',
].join('');

async function loadReaderFixture(page, theme) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/library/documents');
  await page.locator('.native-app-shell .content-wrap').evaluate((root, data) => {
    document.documentElement.setAttribute('data-dv-theme', data.theme);
    root.innerHTML = data.markup;
  }, { theme, markup: ARTICLE_FIXTURE });
  await expect(page.locator('.guide-reader-article h1')).toBeVisible();
}

test('Premium article is fully OLED: toolbar, contents, checklist, callouts and finish actions', async ({ page }) => {
  await loadReaderFixture(page, 'dark');

  await expect(page.locator('.guide-reader-page')).toHaveCSS('background-color', DARK.black);
  await expect(page.locator('.guide-reader-toolbar')).toHaveCSS('background-color', 'rgba(28, 28, 30, 0.94)');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('background-color', DARK.surface);
  await expect(page.locator('.guide-reader-article h1')).toHaveCSS('color', DARK.white);
  await expect(page.locator('.guide-reader-chapter p').first()).toHaveCSS('color', 'rgba(235, 235, 245, 0.88)');
  await expect(page.locator('.guide-toc-trigger')).toHaveCSS('background-color', DARK.input);
  await expect(page.locator('.guide-reader-toc')).toHaveCSS('background-color', DARK.surface);
  await expect(page.locator('.guide-checklist--modern')).toHaveCSS('background-color', DARK.surface);
  await expect(page.locator('.guide-checklist--modern .guide-checklist-item').first()).toHaveCSS('background-color', 'rgba(10, 132, 255, 0.13)');
  await expect(page.locator('.guide-checklist--modern .guide-checklist-track')).toHaveCSS('background-color', DARK.input);
  await expect(page.locator('.guide-reader-callout.warning')).toHaveCSS('background-color', 'rgba(255, 159, 10, 0.12)');
  await expect(page.locator('.guide-chapter-top')).toHaveCSS('background-color', DARK.input);
  await expect(page.locator('.guide-reader-sources-panel')).toHaveCSS('background-color', DARK.surface);
  await expect(page.locator('.guide-reader-finish-actions .guide-print-button')).toHaveCSS('background-color', DARK.input);
  await expect(page.locator('.guide-reader-primary.is-complete')).toHaveCSS('color', 'rgb(50, 215, 75)');

  const layout = await page.evaluate(() => {
    const content = document.querySelector('.native-app-shell .content-wrap');
    const article = document.querySelector('.guide-reader-article');
    const toolbar = document.querySelector('.guide-reader-toolbar');
    return {
      articleRight: article.getBoundingClientRect().right,
      toolbarRight: toolbar.getBoundingClientRect().right,
      viewportWidth: document.documentElement.clientWidth,
      bodyScrollLocked: getComputedStyle(document.body).overflow === 'hidden',
      contentCanScroll: content.scrollHeight > content.clientHeight,
    };
  });
  expect(layout.articleRight).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.toolbarRight).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.bodyScrollLocked).toBe(true);
  expect(layout.contentCanScroll).toBe(true);
});

test('article keeps the original readable light theme', async ({ page }) => {
  await loadReaderFixture(page, 'light');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('.guide-reader-article h1')).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(page.locator('.guide-toc-trigger')).toHaveCSS('background-color', 'rgb(229, 229, 234)');
});

test('reader state cards stay readable in OLED before access is available', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/library/documents');
  await page.evaluate(() => document.documentElement.setAttribute('data-dv-theme', 'dark'));
  await expect(page.locator('.guide-reader-state-card')).toBeVisible();
  await expect(page.locator('.guide-reader-state-card')).toHaveCSS('background-color', DARK.surface);
  await expect(page.locator('.guide-reader-state-card h1')).toHaveCSS('color', DARK.white);
});
