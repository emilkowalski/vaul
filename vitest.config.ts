import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['test/unit/**/*.test.tsx'], setupFiles: ['test/unit/setup.ts'] },
  esbuild: { jsx: 'automatic' },
});
