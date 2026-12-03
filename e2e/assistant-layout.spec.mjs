import { test, expect } from '@playwright/test';

test('AI assistant keeps the first-screen chat layout compact and readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/assistant');

  await expect(page.getByRole('link', { name: 'Сервисы' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'AI-помощник', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Цикл программы' })).toHaveValue('DV-2027');
  await expect(page.locator('.dv-assistant-trust')).toBeVisible();
  await expect(page.locator('.dv-assistant-starters button')).toHaveCount(3);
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
      navTop: nav.getBoundingClientRect().top,
      contentHeight: document.querySelector('.content-wrap').getBoundingClientRect().height,
    };
  });

  expect(layout.threadOverflowY).toBe('auto');
  expect(layout.composerPosition).not.toBe('fixed');
  expect(layout.inputHeight).toBeCloseTo(40, 0);
  expect(layout.thirdStarterBottom).toBeLessThan(layout.composerTop);
  expect(layout.composerTop).toBeLessThan(layout.navTop);
  expect(layout.contentHeight).toBeGreaterThan(600);
});

test('AI assistant hides the mobile tab bar while its message field is focused', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/assistant');

  const shell = page.locator('.assistant-app-shell');
  const mobileNav = page.locator('.mobile-nav');
  const input = page.locator('.dv-assistant-composer textarea');
  await expect(mobileNav).toBeVisible();

  await input.evaluate(element => {
    element.disabled = false;
    element.focus();
  });
  await expect(shell).toHaveAttribute('data-assistant-input-focused', 'true');
  await expect(mobileNav).toBeHidden();

  await input.evaluate(element => element.blur());
  await expect(shell).not.toHaveAttribute('data-assistant-input-focused');
  await expect(mobileNav).toBeVisible();
});
