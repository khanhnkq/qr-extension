import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const HTML_ENTRIES = {
  popup: path.resolve(__dirname, 'src/popup/popup.html'),
  studio: path.resolve(__dirname, 'src/studio/studio.html'),
  snip: path.resolve(__dirname, 'src/snip/snip.html'),
  offscreen: path.resolve(__dirname, 'src/offscreen/offscreen.html'),
};

const activeInputs = Object.fromEntries(
  Object.entries(HTML_ENTRIES).filter(([, filePath]) => fs.existsSync(filePath)),
);

export default defineConfig({
  base: './',
  plugins: [preact(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: activeInputs,
    },
  },
});
