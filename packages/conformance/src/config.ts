import { resolve } from 'node:path';
import { devices, type PlaywrightTestConfig } from '@playwright/test';

/** The browsers, timing and reporting the suite is written for. */
export function conformanceConfig(frameworks: string[], baseURL: string): PlaywrightTestConfig {
  // Specs name their tests while they load, in every worker, before there's a page to ask.
  process.env.VAUL_CONFORMANCE = frameworks.join();
  return {
    // Playwright's default is beside the config, which can be inside node_modules.
    outputDir: resolve('test-results'),
    fullyParallel: true,
    workers: 3,
    retries: 0,
    use: { baseURL, trace: 'retain-on-failure', actionTimeout: 5000 },
    reporter: process.env.RESULT ? [['list'], ['json', { outputFile: process.env.RESULT }]] : 'list',
    projects: [
      { name: 'chromium', use: devices['Desktop Chrome'] },
      { name: 'webkit', use: devices['Desktop Safari'] },
      { name: 'firefox', use: devices['Desktop Firefox'] },
      { name: 'iphone', use: devices['iPhone 15 Pro'] },
      { name: 'pixel', use: devices['Pixel 7'] },
    ],
  };
}
