import { test, expect } from '@playwright/test';

test('Home presents the DV-2027 status, five-step readiness and the next action', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'DV Navigator', exact: true })).toBeVisible();
  await expect(page.getByText(/DV-2027 · Ожидаем окно подачи/)).toBeVisible();
  await expect(page.getByText(/из 5/)).toBeVisible();
  await expect(page.getByText(/Следующий шаг:/)).toBeVisible();
  await expect(page.getByText(/Слушание по делу Ivannikov v\. Rubio/)).toBeVisible();
  await expect(page.getByText(/11 декабря 2026/)).toBeVisible();
});

test('Home keeps the four primary preparation tools and the three curated updates', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  for (const label of [
    'Проверка фото 600×600',
    'Допуск к DV-2027',
    'AI-помощник',
    'Данные паспорта и ФИО',
  ]) {
    await expect(page.getByText(label, { exact: false }).first()).toBeVisible();
  }

  await expect(page.getByRole('heading', { name: 'Актуальное по DV-2027' })).toBeVisible();
  await expect(page.getByText(/Слушание по делу Ivannikov v\. Rubio/)).toBeVisible();
  await expect(page.getByText(/паспорт.*сбор \$1/i)).toBeVisible();
  await expect(page.getByText(/Почему ближайший цикл называется DV-2027, а не DV-2028/)).toBeVisible();
  await expect(page.getByText(/не связан с Госдепартаментом США/)).toBeVisible();
});
