import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../public_html/assets/vue', import.meta.url)),
    emptyOutDir: mode !== 'login',
    sourcemap: false,
    // Login and chat each have a self-contained entry, with no asset dependencies.
    rollupOptions: {
      input: fileURLToPath(new URL(mode === 'login' ? './src/login/main.ts' : './src/entry.ts', import.meta.url)),
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: mode === 'login' ? 'login.mjs' : 'assistant-chat-pilot.mjs',
        inlineDynamicImports: true,
      },
    },
  },
  test: { environment: 'jsdom' },
}))
