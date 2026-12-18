import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../public_html/assets/vue', import.meta.url)),
    emptyOutDir: true,
    sourcemap: false,
    // This pilot is one self-contained optional module; it has no runtime
    // dependency on a manifest or on files outside the public asset root.
    rollupOptions: {
      input: fileURLToPath(new URL('./src/entry.ts', import.meta.url)),
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: 'assistant-chat-pilot.mjs',
        inlineDynamicImports: true,
      },
    },
  },
  test: { environment: 'jsdom' },
})
