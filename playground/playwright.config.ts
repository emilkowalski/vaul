import { defineConfig } from '@playwright/test';
import { conformanceConfig } from '@vaul/conformance/playwright';
import { frameworks } from './frameworks';

const url = process.env.VAUL_PLAYGROUND_URL;
const baseURL = url ?? 'http://127.0.0.1:3460';
export default defineConfig({
  ...conformanceConfig(
    frameworks.map(({ id }) => id),
    baseURL,
  ),
  testDir: './tests',
  webServer: url ? undefined : { command: 'node serve.mjs', url: baseURL, reuseExistingServer: !process.env.CI },
});
