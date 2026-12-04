import { test, expect } from '@playwright/test';

const routes = [
  { name: 'Home', path: '/' },
  { name: 'Library', path: '/library' },
  { name: 'Documents', path: '/documents' },
  { name: 'Photo', path: '/photo' },
  { name: 'Profile', path: '/profile' },
];

async function installObservers(page, telegramMode) {
  await page.addInitScript(({ telegramMode }) => {
    if (telegramMode) {
      const webApp = {
        initData: '',
        version: '8.0',
        platform: 'ios',
        colorScheme: 'light',
        viewportHeight: window.innerHeight,
        viewportStableHeight: window.innerHeight,
        ready() {},
        expand() {},
        onEvent() {},
        offEvent() {},
        setBackgroundColor() {},
        setHeaderColor() {},
        setBottomBarColor() {},
        HapticFeedback: { selectionChanged() {} },
      };
      window.Telegram = { WebApp: webApp };
    }

    const metrics = { lcp: null, cls: 0, interactions: [] };
    window.__dvPerformanceMetrics = metrics;

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) metrics.cls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {}

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) metrics.lcp = entry.startTime;
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}

    try {
      const interactions = new Map();
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.interactionId) continue;
          interactions.set(entry.interactionId, Math.max(
            interactions.get(entry.interactionId) || 0,
            entry.duration,
          ));
        }
        metrics.interactions = [...interactions.values()].sort((a, b) => a - b);
      }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
    } catch {}
  }, { telegramMode });
}

async function collectRoute(browser, viewport, telegramMode, route) {
  const context = await browser.newContext(viewport);
  const page = await context.newPage();
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));

  await installObservers(page, telegramMode);
  const startedAt = Date.now();
  const response = await page.goto(route.path, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.native-app-shell')).toBeVisible();
  await page.waitForTimeout(1100);

  const metrics = await page.evaluate(() => {
    const resources = performance.getEntriesByType('resource');
    const scripts = resources.filter((entry) => /\.js(?:\?|$)/i.test(entry.name));
    const stylesheets = resources.filter((entry) => /\.css(?:\?|$)/i.test(entry.name));
    const fontResources = resources.filter((entry) => /\.(?:woff2?|ttf|otf)(?:\?|$)/i.test(entry.name));
    const navigation = performance.getEntriesByType('navigation')[0];
    const observed = window.__dvPerformanceMetrics || {};
    const interactionValues = observed.interactions || [];

    return {
      lcpMs: observed.lcp === null ? null : Math.round(observed.lcp),
      cls: Number((observed.cls || 0).toFixed(4)),
      interactionLatencySampleMs: interactionValues.length ? Math.round(Math.max(...interactionValues)) : null,
      interactionSamples: interactionValues.length,
      jsTransferBytes: scripts.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
      jsDecodedBytes: scripts.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
      jsResourceCount: scripts.length,
      cssTransferBytes: stylesheets.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
      cssDecodedBytes: stylesheets.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
      cssResourceCount: stylesheets.length,
      fontResourceCount: fontResources.length,
      fontTransferBytes: fontResources.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
      resourceCount: resources.length,
      ttfbMs: navigation ? Math.round(navigation.responseStart) : null,
      domContentLoadedMs: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null,
      loadEventMs: navigation ? Math.round(navigation.loadEventEnd) : null,
    };
  });

  const initialRequestCount = requests.length;
  const initialSupabaseRequestCount = requests.filter((url) => url.includes('.supabase.co/') || url.includes('.supabase.in/') || url.includes('/rest/v1/')).length;

  // Sample a real, safe navigation interaction after collecting load metrics.
  // The active destination only changes the current view; it never edits data.
  const activeNav = page.locator(viewport.isMobile
    ? '.mobile-nav button.active'
    : '.side-nav button[aria-current="page"]').first();
  if (await activeNav.count()) {
    await activeNav.click();
    await page.waitForTimeout(300);
  }
  const interactionMetrics = await page.evaluate(() => {
    const values = window.__dvPerformanceMetrics?.interactions || [];
    return {
      interactionLatencySampleMs: values.length ? Math.round(Math.max(...values)) : null,
      interactionSamples: values.length,
    };
  });

  const result = {
    route: route.name,
    path: route.path,
    viewport: viewport.isMobile ? 'mobile-telegram-webview-emulation' : 'desktop-chromium',
    status: response?.status() ?? null,
    navigationWallMs: Date.now() - startedAt,
    requestCount: initialRequestCount,
    supabaseRequestCount: initialSupabaseRequestCount,
    externalFontRequestCount: requests.filter((url) => /fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(url)).length,
    ...metrics,
    ...interactionMetrics,
  };

  await context.close();
  return result;
}

test('performance baseline: five key routes on desktop and Telegram mobile emulation', async ({ browser }) => {
  const results = [];
  for (const viewport of [
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    { viewport: { width: 1365, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 },
  ]) {
    for (const route of routes) {
      const result = await collectRoute(browser, viewport, viewport.isMobile, route);
      results.push(result);
      console.log('[DV_PERFORMANCE_BASELINE] ' + JSON.stringify(result));
      expect(result.status, route.path + ' should return a successful document response').toBe(200);
      expect(result.externalFontRequestCount, route.path + ' should not request third-party web fonts').toBe(0);
    }
  }

  console.log('[DV_PERFORMANCE_BASELINE_SUMMARY] ' + JSON.stringify(results));
});
