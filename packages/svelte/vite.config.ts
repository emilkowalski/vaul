import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    svelte({ compilerOptions: { discloseVersion: false } }),
    {
      name: 'playground-css',
      // The playground loads Vaul's stylesheet once for all adapters.
      enforce: 'pre',
      load(id) {
        if (id.endsWith('.css')) return '';
      },
    },
  ],
  build: {
    outDir: 'dist/demo',
    rolldownOptions: { output: { codeSplitting: false } },
    lib: {
      entry: 'demo/index.ts',
      formats: ['es'],
      fileName: () => 'index.js',
    },
  },
});
