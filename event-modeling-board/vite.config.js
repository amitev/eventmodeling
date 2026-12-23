import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  resolve: {
    alias: { '@codemirror/language-data': fileURLToPath(new URL('./src/dialogs/noCodeLanguages.js', import.meta.url)) },
  },
  server: { proxy: { '/api': `http://localhost:${process.env.PORT || 3300}` } },
  build: {
    outDir: fileURLToPath(new URL('../cli/board/public', import.meta.url)),
    emptyOutDir: true,
  },
});
