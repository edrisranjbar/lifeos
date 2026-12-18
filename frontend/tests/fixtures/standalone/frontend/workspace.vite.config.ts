import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [vue({ template: { transformAssetUrls: false } })],
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../public_html/assets/vue', import.meta.url)),
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: fileURLToPath(new URL('./src/workspace-views.ts', import.meta.url)),
      name: 'LifeOsWorkspaceViews',
      formats: ['iife'],
      fileName: () => 'workspace-views.js',
    },
  },
})
