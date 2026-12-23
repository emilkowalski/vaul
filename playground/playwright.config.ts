import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.VAUL_PLAYGROUND_URL ?? 'http://127.0.0.1:3460';
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 3,
  retries: 0,
  use: { baseURL, trace: 'retain-on-failure', actionTimeout: 5000 },
  reporter: process.env.RESULT ? [['list'], ['json', { outputFile: process.env.RESULT }]] : 'list',
  webServer: process.env.VAUL_PLAYGROUND_URL
    ? undefined
    : {
        command: 'node serve.mjs',
        url: baseURL,
        reuseExistingServer: !process.env.CI,
      },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'iphone', use: devices['iPhone 15 Pro'] },
    { name: 'pixel', use: devices['Pixel 7'] },
  ],
});
