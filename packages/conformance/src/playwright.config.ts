import type { PlaywrightTestConfig } from '@playwright/test';
import { conformanceConfig } from './config.js';

// Loaded by bin.mjs, which serves the module under test first.
const config: PlaywrightTestConfig = {
  ...conformanceConfig(['adapter'], process.env.VAUL_CONFORMANCE_URL!),
  testDir: './specs',
};
export default config;
