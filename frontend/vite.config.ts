import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => ({
  plugins: [
    vue(),
    // SPA-scoped style streams are produced by the production SPA config.
    // Component tests exercise behavior without loading those CSS assets.
    ...(mode === 'test' ? [{
      name: 'lifeos-test-scoped-css',
      resolveId(id: string) { if (/^virtual:lifeosScoped-[a-z-]+\.css$/.test(id)) return '\0' + id },
      load(id: string) { if (id.startsWith('\0virtual:lifeosScoped-')) return '' },
    }] : []),
  ],
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../public_html/assets/vue', import.meta.url)),
    emptyOutDir: mode !== 'login' && mode !== 'shared',
    sourcemap: false,
    // Login and chat each have a self-contained entry, with no asset dependencies.
    rollupOptions: {
      input: fileURLToPath(new URL(mode === 'login' ? './src/login/main.ts' : mode === 'shared' ? './src/shared/main.ts' : './src/entry.ts', import.meta.url)),
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: mode === 'login' ? 'login.mjs' : mode === 'shared' ? 'shared-note.mjs' : 'assistant-chat-pilot.mjs',
        inlineDynamicImports: true,
      },
    },
  },
  test: { environment: 'jsdom' },
}))
