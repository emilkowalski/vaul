import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue()],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist/demo',
    lib: { entry: 'demo/index.ts', formats: ['es'], fileName: () => 'index.js' },
    rollupOptions: {
      output: { inlineDynamicImports: true },
      plugins: [
        {
          name: 'playground-css',
          generateBundle(_, bundle) {
            // The playground loads the shared stylesheet once for all frameworks.
            for (const file of Object.keys(bundle)) {
              if (file.endsWith('.css')) delete bundle[file];
            }
          },
        },
      ],
    },
  },
});
