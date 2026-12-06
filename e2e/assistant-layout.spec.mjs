import { test, expect } from '@playwright/test';

test('AI assistant keeps the first-screen chat layout compact and readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/assistant');

  await expect(page.getByRole('heading', { name: 'AI-помощник', exact: true })).toBeVisible();
  await expect(page.locator('.dv-assistant-cycle-control')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Почему сейчас DV-2027, а не DV-2028/ })).toBeVisible();
  await expect(page.locator('.dv-assistant-trust')).toBeVisible();
  await expect(page.locator('.dv-assistant-starters button')).toHaveCount(4);
  await expect(page.locator('.dv-assistant-composer textarea')).toHaveAttribute('placeholder', 'Задайте вопрос по DV...');
  await expect(page.getByText(/До \d+ вопросов в сутки/)).toBeVisible();
  await expect(page.getByText('ВЫ', { exact: true })).toHaveCount(0);

  const layout = await page.evaluate(() => {
    const thread = document.querySelector('.dv-assistant-thread');
    const composer = document.querySelector('.dv-assistant-composer');
    const thirdStarter = document.querySelectorAll('.dv-assistant-starters button')[2];
    const composerInput = document.querySelector('.dv-assistant-composer textarea');
    const nav = document.querySelector('.mobile-nav');
    const threadStyle = getComputedStyle(thread);
    const composerStyle = getComputedStyle(composer);
    return {
      threadOverflowY: threadStyle.overflowY,
      threadMinHeight: threadStyle.minHeight,
      composerPosition: composerStyle.position,
      inputHeight: composerInput.getBoundingClientRect().height,
      thirdStarterBottom: thirdStarter.getBoundingClientRect().bottom,
      composerTop: composer.getBoundingClientRect().top,
      navPresent: Boolean(nav),
      viewportHeight: window.innerHeight,
      composerBottom: composer.getBoundingClientRect().bottom,
      contentHeight: document.querySelector('.content-wrap').getBoundingClientRect().height,
    };
  });

  expect(layout.threadOverflowY).toBe('auto');
  expect(layout.composerPosition).not.toBe('fixed');
  expect(layout.inputHeight).toBeGreaterThanOrEqual(40); // Empty composer may grow to 64px from the native textarea auto-size.
  expect(layout.inputHeight).toBeLessThanOrEqual(64);
  expect(layout.thirdStarterBottom).toBeLessThan(layout.composerTop);
  expect(layout.navPresent).toBe(false);
  expect(layout.composerBottom).toBeLessThanOrEqual(layout.viewportHeight);
  expect(layout.contentHeight).toBeGreaterThan(600);
});

test('AI assistant has no legacy bottom tab bar, including while the keyboard viewport is active', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/assistant');

  const shell = page.locator('.assistant-app-shell');
  const mobileNav = page.locator('.mobile-nav');
  const input = page.locator('.dv-assistant-composer textarea');
  await expect(mobileNav).toHaveCount(0);
  await expect(input).toBeVisible();
  await shell.evaluate(element => element.setAttribute('data-keyboard-open', 'true'));
  await expect(input).toBeVisible();
  await shell.evaluate(element => element.removeAttribute('data-keyboard-open'));
  await expect(mobileNav).toHaveCount(0);
});
