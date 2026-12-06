import { test, expect } from '@playwright/test';

const OLED = {
  background: 'rgb(0, 0, 0)',
  surface: 'rgb(28, 28, 30)',
  text: 'rgb(255, 255, 255)',
  blue: 'rgb(10, 132, 255)',
};

async function setDarkThemeAfterBootstrap(page) {
  // GlobalProvider sets the initial Telegram/system theme on mount.
  // Wait for that one-time sync before overriding it for this visual test.
  await expect(page.locator('html')).toHaveAttribute('data-dv-theme', /^(light|dark)$/);
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-dv-theme', 'dark');
    document.documentElement.style.colorScheme = 'dark';
  });
  await expect(page.locator('html')).toHaveAttribute('data-dv-theme', 'dark');
}

const publicRoutes = [
  { path: '/', surface: '[data-testid="readiness-dashboard"]', surfaceColor: 'rgb(8, 20, 38)', canvasColor: 'rgb(0, 0, 0)', heading: 'header h1', headingColor: 'rgb(255, 255, 255)' },
  { path: '/tools', surface: '.tools-service-list', heading: '.wizard-header-native h2' },
  { path: '/preparation', surface: '.pp-progress-card', heading: '.pp-header h1' },
  { path: '/eligibility', surface: '.service-step-panel', heading: '.wizard-header-native h2' },
  { path: '/?open=photo-check', surface: '.photo-check-sheet', surfaceColor: 'rgb(23, 27, 37)', heading: '#photo-check-sheet-title', headingColor: 'rgb(255, 255, 255)' },
  { path: '/documents', surface: '.dv-vault__card', heading: '.dv-vault__header h2' },
  { path: '/assistant', surface: '.dv-assistant-composer', surfaceColor: 'rgba(28, 28, 30, 0.92)', heading: '.dv-assistant-page-heading h2' },
  { path: '/library', surface: '.native-library-locked-panel', heading: '.wizard-header-native h2' },
  { path: '/news', surface: '.service-workspace--news .service-step-panel', heading: '.wizard-header-native h2' },
  { path: '/profile', surface: '.profile-v2-user-card, .profile-v2-login-card', heading: '.profile-v2-header h1' },
  { path: '/premium', surface: '.native-transactions-section', heading: '.wizard-header-native h2' },
  { path: '/winner', surface: '.native-library-locked-panel', heading: '.wizard-header-native h2' },
  { path: '/privacy', surface: '.terms-page-card', heading: '.terms-page-card h1' },
  { path: '/terms', surface: '.terms-page-card', heading: '.terms-page-card h1' },
  { path: '/paysupport', surface: '.terms-page-card', heading: '.terms-page-card h1' },
];

test('OLED applies to every public app section and the shared navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const route of publicRoutes) {
    const response = await page.goto(route.path);
    expect(response?.ok(), route.path + ' returns HTTP success').toBeTruthy();
    await setDarkThemeAfterBootstrap(page);

    const surface = page.locator(route.surface).first();
    const heading = page.locator(route.heading).first();
    await expect(surface, route.path + ' main surface exists').toBeVisible();
    await expect(heading, route.path + ' page heading exists').toBeVisible();
    if (route.path === '/profile') {
      await expect(page.locator('.profile-v2-support-link .profile-v2-row-copy strong'))
        .toHaveCSS('color', 'rgb(255, 255, 255)');
    }

    const rendered = await page.evaluate((selectors) => {
      const shell = document.querySelector('.native-app-shell');
      const card = document.querySelector(selectors.surface);
      const title = document.querySelector(selectors.heading);
      const action = selectors.action ? document.querySelector(selectors.action) : null;
      const dock = document.querySelector('.mobile-nav');
      const style = element => {
        const computed = getComputedStyle(element);
        return {
          background: computed.backgroundColor,
          color: computed.color,
          border: computed.borderTopColor,
        };
      };
      const actionRules = [];
      if (action) {
        for (const sheet of [...document.styleSheets]) {
          try {
            for (const rule of [...sheet.cssRules]) {
              if (!rule.selectorText || !action.matches(rule.selectorText)) continue;
              const bg = rule.style?.getPropertyValue('background-color') || rule.style?.getPropertyValue('background');
              if (bg) actionRules.push({
                selector: rule.selectorText,
                background: bg,
                priority: rule.style.getPropertyPriority('background-color') || rule.style.getPropertyPriority('background'),
              });
            }
          } catch {}
        }
      }
      return {
        theme: document.documentElement.getAttribute('data-dv-theme'),
        shellBackground: getComputedStyle(shell).backgroundColor,
        shellSurfaceToken: getComputedStyle(shell).getPropertyValue('--surface').trim(),
        shellBackgroundToken: getComputedStyle(shell).getPropertyValue('--bg').trim(),
        shellBrandToken: getComputedStyle(shell).getPropertyValue('--brand-blue').trim(),
        surface: style(card),
        heading: style(title),
        action: action ? style(action) : null,
        actionInlineStyle: action?.getAttribute('style') || null,
        actionRules,
        dock: dock ? style(dock) : null,
      };
    }, {
      surface: route.surface,
      heading: route.heading,
      action: route.action || null,
    });

    expect(rendered.theme, route.path + ' theme attribute').toBe('dark');
    expect(rendered.shellBackground, route.path + ' OLED canvas').toBe(route.canvasColor || OLED.background);
    expect(rendered.shellSurfaceToken.toLowerCase(), route.path + ' shell surface token').toBe('#1c1c1e');
    expect(rendered.shellBackgroundToken.toLowerCase(), route.path + ' shell background token').toMatch(/^#(?:000|000000)$/);
    expect(rendered.surface.background, route.path + ' main card surface').toBe(route.surfaceColor || OLED.surface);
    expect(rendered.heading.color, route.path + ' primary text').toBe(route.headingColor || OLED.text);
    await expect(page.locator('.sidebar, .side-nav, .mobile-nav, .topbar')).toHaveCount(0);

    if (route.action) {
      await expect(page.locator(route.action).first(), route.path + ' CTA final background after transition')
        .toHaveCSS('background-color', OLED.blue);
      expect(rendered.action.color, 'Home CTA contrast').toBe(OLED.text);
    }
  }
});

test('legal pages and separately bundled administration screens use dark surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const path of ['/privacy', '/terms', '/paysupport']) {
    await page.goto(path);
    await setDarkThemeAfterBootstrap(page);
    await expect(page.locator('.terms-page-card')).toHaveCSS('background-color', OLED.surface);
    await expect(page.locator('.terms-page-card h1')).toHaveCSS('color', OLED.text);
  }

  await page.goto('/admin/analytics');
  await setDarkThemeAfterBootstrap(page);
  await page.evaluate(() => {
    const host = document.querySelector('.aa-page') || document.querySelector('.native-app-shell');
    const sample = document.createElement('section');
    sample.className = 'aa-section';
    sample.textContent = 'Theme audit sample';
    host.append(sample);
  });
  await expect(page.locator('.aa-section').last()).toHaveCSS('background-color', OLED.surface);
  await expect(page.locator('.aa-page')).toHaveCSS('color', OLED.text);

  await page.goto('/admin/refunds');
  await setDarkThemeAfterBootstrap(page);
  await page.evaluate(() => {
    const host = document.querySelector('.rc-page') || document.querySelector('.native-app-shell');
    const sample = document.createElement('section');
    sample.className = 'rc-workspace';
    sample.textContent = 'Theme audit sample';
    host.append(sample);
  });
  await expect(page.locator('.rc-workspace').last()).toHaveCSS('background-color', OLED.surface);
  await expect(page.locator('.rc-page')).toHaveCSS('color', OLED.text);
});

test('light theme keeps the original white native surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tools');
  const palette = await page.locator('.native-app-shell').evaluate(shell => {
    document.documentElement.setAttribute('data-dv-theme', 'light');
    const styles = getComputedStyle(shell);
    return {
      surface: styles.getPropertyValue('--surface').trim(),
      ink: styles.getPropertyValue('--ink').trim(),
      group: getComputedStyle(document.querySelector('.tools-service-list')).backgroundColor,
    };
  });
  expect(palette.surface.toLowerCase()).toMatch(/^#(?:fff|ffffff)$/);
  expect(palette.ink.toLowerCase()).toMatch(/^#(?:000|000000)$/);
  expect(palette.group).toBe('rgb(255, 255, 255)');
});
