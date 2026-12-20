import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { kanbanControllerPlugin } from './kanban-controller-plugin.mjs'

export default defineConfig({
  base: '/assets/vue-spa/',
  plugins: [kanbanControllerPlugin(), vue({template: {transformAssetUrls: false}})],
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../public_html/assets/vue-spa/', import.meta.url)),
    // Preserve hashed chunks for tabs from the previous release.
    emptyOutDir: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./src/spa/entry.ts', import.meta.url)),
      preserveEntrySignatures: 'strict',
      output: {entryFileNames: 'entry.js', chunkFileNames: 'chunks/[name]-[hash].js', assetFileNames: 'chunks/[name]-[hash][extname]'},
    },
  },
})
