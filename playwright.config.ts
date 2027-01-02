import { defineConfig, devices } from '@playwright/test';

/**
 * Every spec runs on desktop engines with a mouse and on emulated phones and tablets with touch,
 * so gestures are exercised with both pointer types and across Blink, WebKit and Gecko.
 */
export default defineConfig({
  testDir: './test/tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Gesture tests measure velocity from real frame timing; too many browsers at once drop frames.
  workers: '50%',
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  webServer: {
    command: process.env.CI ? 'pnpm build && pnpm start' : 'pnpm dev',
    url: 'http://localhost:3000',
    cwd: './test',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    // Desktop, mouse.
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    // Phones, touch.
    { name: 'iphone', use: { ...devices['iPhone 15 Pro'] } },
    { name: 'iphone-se', use: { ...devices['iPhone SE'] } },
    { name: 'iphone-landscape', use: { ...devices['iPhone 15 Pro landscape'] } },
    { name: 'pixel', use: { ...devices['Pixel 7'] } },
    // Tablet, touch.
    { name: 'ipad', use: { ...devices['iPad Pro 11'] } },
  ],
});
