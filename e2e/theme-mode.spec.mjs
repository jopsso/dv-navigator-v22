import { test, expect } from '@playwright/test';

const OLED = {
  background: 'rgb(0, 0, 0)',
  surface: 'rgb(28, 28, 30)',
  text: 'rgb(255, 255, 255)',
  blue: 'rgb(10, 132, 255)',
};

test('OLED mode applies to Home, Services and Preparation, including the floating dock', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const cases = [
    {
      path: '/',
      surface: '.apple-home .hero-card.personal-journey-card',
      heading: '.apple-home .hero-card.personal-journey-card h2',
      action: '.apple-home .hero-card.personal-journey-card .home-focus-button',
    },
    {
      path: '/tools',
      surface: '.tools-service-list',
      heading: '.tools-service-item .list-body strong',
      action: null,
    },
    {
      path: '/preparation',
      surface: '.native-checklist-group',
      heading: '.native-preparation-checklist-heading',
      action: null,
    },
  ];

  for (const route of cases) {
    await page.goto(route.path);
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-dv-theme', 'dark');
    });

    const rendered = await page.evaluate((selectors) => {
      const shell = document.querySelector('.native-app-shell');
      const surface = document.querySelector(selectors.surface);
      const heading = document.querySelector(selectors.heading);
      const action = selectors.action ? document.querySelector(selectors.action) : null;
      const dock = document.querySelector('.mobile-nav');
      const style = (element) => {
        const computed = getComputedStyle(element);
        return {
          background: computed.backgroundColor,
          color: computed.color,
          border: computed.borderTopColor,
        };
      };

      return {
        shellBackground: getComputedStyle(shell).backgroundColor,
        surfaceToken: getComputedStyle(shell).getPropertyValue('--surface').trim(),
        backgroundToken: getComputedStyle(shell).getPropertyValue('--bg').trim(),
        surface: style(surface),
        heading: style(heading),
        action: action ? style(action) : null,
        dock: style(dock),
      };
    }, route);

    expect(rendered.shellBackground, route.path + ' shell canvas').toBe(OLED.background);
    expect(rendered.surfaceToken.toLowerCase(), route.path + ' shell surface token').toBe('#1c1c1e');
    expect(rendered.backgroundToken.toLowerCase(), route.path + ' shell background token').toMatch(/^#(?:000|000000)$/);
    expect(rendered.surface.background, route.path + ' main surface').toBe(OLED.surface);
    expect(rendered.heading.color, route.path + ' primary text').toBe(OLED.text);
    expect(rendered.dock.background, route.path + ' floating dock glass').toContain('28, 28, 30');
    expect(await page.locator('.mobile-nav').isVisible()).toBeTruthy();

    if (rendered.action) {
      expect(rendered.action.background, 'Home/Preparation main CTA').toBe(OLED.blue);
      expect(rendered.action.color, 'Home/Preparation CTA contrast').toBe(OLED.text);
    }
  }
});

test('light theme keeps the original white native surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tools');
  const palette = await page.locator('.native-app-shell').evaluate((shell) => {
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
