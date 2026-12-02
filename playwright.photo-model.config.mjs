import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3000';

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/photo-accessory-mobile.spec.mjs', '**/photo-official-examples.spec.mjs'],
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  timeout: 120_000,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: 30_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'iphone-safari-emulation',
      use: { ...devices['iPhone 15'], browserName: 'webkit' },
    },
    {
      name: 'pixel-chromium-emulation',
      use: { ...devices['Pixel 7'], browserName: 'chromium' },
    },
  ],
  webServer: {
    command: 'npm start',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
