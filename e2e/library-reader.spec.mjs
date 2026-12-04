import { test, expect } from '@playwright/test';

const DARK = {
  black: 'rgb(0, 0, 0)',
  surface: 'rgb(28, 28, 30)',
  input: 'rgb(44, 44, 46)',
  white: 'rgb(255, 255, 255)',
};

const ARTICLE_FIXTURE = [
  '<main id="top" class="guide-reader-page" style="--guide-font-size:16px">',
  '<header class="guide-reader-toolbar guide-reader-toolbar--compact">',
  '<a class="guide-reader-back">‹ Библиотека</a><div class="guide-reader-current-chapter">Сначала определите, какие документы нужны именно вам</div>',
  '<div class="guide-reader-toolbar-actions"><button class="guide-reader-icon-button">☷</button><button class="guide-reader-icon-button guide-reader-aa-button">Аа</button></div>',
  '<div class="guide-reading-progress-top"><span style="width:42%"></span></div></header>',
  '<article class="guide-reader-article"><div class="guide-reader-kicker">DV NAVIGATOR LIBRARY · 05 · ДОКУМЕНТЫ</div>',
  '<h1>Полное руководство по документам DV</h1>',
  '<p class="guide-reader-summary">Как составить персональную папку документов и сверить требования.</p>',
  '<div class="guide-reader-meta"><span>12 мин. чтения</span><span>Проверено 04.12.2026</span><span>Руководство 5 из 8</span></div>',
  '<div class="guide-reader-chapters"><section class="guide-reader-chapter" data-guide-section><div class="guide-chapter-number">ГЛАВА 01</div>',
  '<h2>Сначала определите, какие документы нужны именно вам</h2><p>Универсального одинакового набора для всех стран нет.</p>',
  '<aside class="guide-reader-callout warning"><strong>Важно о KCC</strong><p>Следуйте конкретным официальным инструкциям.</p></aside>',
  '<a class="guide-chapter-action"><span>Отметить собранные документы в «Документах»</span><span>›</span></a></section></div>',
  '<section class="guide-reader-sources-panel"><h2>Официальные материалы</h2><a>Госдепартамент</a></section>',
  '<section class="guide-reader-finish"><h2>Закончили чтение?</h2><button class="guide-reader-primary is-complete">✓ Прочитано</button></section>',
  '<section class="guide-reader-next-guide-card"><small>СЛЕДУЮЩЕЕ РУКОВОДСТВО</small><a><strong>DS-260: подготовка, заполнение и отправка</strong><small>10 мин. чтения</small></a><button class="guide-reader-back-to-top">Наверх ↑</button></section>',
  '</article></main>',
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

test('Premium reader uses a compact one-row toolbar and OLED article surfaces', async ({ page }) => {
  await loadReaderFixture(page, 'dark');
  await expect(page.locator('.guide-reader-page')).toHaveCSS('background-color', DARK.black);
  await expect(page.locator('.guide-reader-toolbar')).toHaveCSS('background-color', 'rgba(18, 18, 20, 0.94)');
  await expect(page.locator('.guide-reader-toolbar')).toHaveCSS('position', 'sticky');
  await expect(page.locator('.guide-reader-toolbar')).toHaveCSS('z-index', '120');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('border-top-width', '0px');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.guide-reader-chapter p').first()).toHaveCSS('font-size', '16px');
  await expect(page.locator('.guide-reader-chapter p').first()).toHaveCSS('line-height', '24.8px');
  await expect(page.locator('.guide-reader-article h1')).toHaveCSS('color', DARK.white);
  await expect(page.locator('.guide-reader-chapter p').first()).toHaveCSS('color', 'rgba(235, 235, 245, 0.88)');
  await expect(page.locator('.guide-reading-progress-top')).toHaveCSS('height', '2px');
  await expect(page.locator('.guide-reader-next-guide-card')).toHaveCSS('background-color', DARK.surface);
  await expect(page.locator('.guide-chapter-action')).toHaveCSS('color', 'rgb(90, 169, 255)');
  await expect(page.locator('.guide-reader-current-chapter')).toBeVisible();
  await expect(page.locator('.guide-reader-finish')).toBeVisible();
  await expect(page.locator('.guide-checklist--modern')).toHaveCount(0);
  const layout = await page.evaluate(() => {
    const content = document.querySelector('.native-app-shell .content-wrap');
    const article = document.querySelector('.guide-reader-article');
    const toolbar = document.querySelector('.guide-reader-toolbar');
    return {
      articleRight: article.getBoundingClientRect().right,
      toolbarRight: toolbar.getBoundingClientRect().right,
      toolbarHeight: toolbar.getBoundingClientRect().height,
      viewportWidth: document.documentElement.clientWidth,
      bodyScrollLocked: getComputedStyle(document.body).overflow === 'hidden',
      contentCanScroll: content.scrollHeight > content.clientHeight,
    };
  });
  expect(layout.articleRight).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.toolbarRight).toBeLessThanOrEqual(layout.viewportWidth + 1);
  expect(layout.toolbarHeight).toBeLessThanOrEqual(46);
  expect(layout.bodyScrollLocked).toBe(true);
  expect(layout.contentCanScroll).toBe(true);
});

test('article uses a clean transparent editorial canvas in the light theme', async ({ page }) => {
  await loadReaderFixture(page, 'light');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('border-top-width', '0px');
  await expect(page.locator('.guide-reader-article')).toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.guide-reader-article h1')).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(page.locator('.guide-reader-next-guide-card')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});


test('reader toolbar stays flush with the scroll viewport and covers moving text', async ({ page }) => {
  await loadReaderFixture(page, 'dark');
  await page.locator('.guide-reader-chapter').evaluate((chapter) => {
    chapter.insertAdjacentHTML('beforeend', Array.from({ length: 18 }, () =>
      '<p>Текст руководства для проверки поведения закреплённой панели при прокрутке страницы.</p>'
    ).join(''));
  });
  const metrics = await page.evaluate(async () => {
    const scrollRoot = document.querySelector('.native-app-shell .content-wrap');
    const toolbar = document.querySelector('.guide-reader-toolbar--compact');
    scrollRoot.scrollTop = 180;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rootRect = scrollRoot.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();
    const style = getComputedStyle(toolbar);
    return {
      topGap: toolbarRect.top - rootRect.top,
      position: style.position,
      zIndex: style.zIndex,
      background: style.backgroundColor,
      paddingTop: style.paddingTop,
      scrollTop: scrollRoot.scrollTop,
    };
  });
  expect(metrics.scrollTop).toBeGreaterThan(0);
  expect(Math.abs(metrics.topGap)).toBeLessThanOrEqual(1);
  expect(metrics.position).toBe('sticky');
  expect(metrics.zIndex).toBe('120');
  expect(metrics.background).toBe('rgba(18, 18, 20, 0.94)');
});

test('reader state cards stay readable in OLED before access is available', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/library/documents');
  await page.evaluate(() => document.documentElement.setAttribute('data-dv-theme', 'dark'));
  await expect(page.locator('.guide-reader-state-card')).toBeVisible();
  await expect(page.locator('.guide-reader-state-card')).toHaveCSS('background-color', DARK.surface);
  await expect(page.locator('.guide-reader-state-card h1')).toHaveCSS('color', DARK.white);
});
