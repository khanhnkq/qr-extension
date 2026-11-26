import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const HTML_PATHS = [
  'src/popup/popup.html',
  'src/studio/studio.html',
  'src/snip/snip.html',
  'src/offscreen/offscreen.html',
];

const CONTENT_SCRIPTS = ['dom-scanner', 'snip-overlay', 'result-widget'];

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function run() {
  const existingHtml = HTML_PATHS.filter((rel) =>
    fs.existsSync(path.join(ROOT_DIR, rel)),
  );

  if (existingHtml.length > 0) {
    await build({
      root: ROOT_DIR,
      configFile: path.join(ROOT_DIR, 'vite.config.ts'),
    });
  } else {
    fs.rmSync(DIST_DIR, { recursive: true, force: true });
    copyDirRecursive(PUBLIC_DIR, DIST_DIR);
  }

  const swEntry = path.join(ROOT_DIR, 'src/background/service-worker.ts');
  if (fs.existsSync(swEntry)) {
    await build({
      root: ROOT_DIR,
      configFile: false,
      publicDir: false,
      define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
      },
      build: {
        outDir: DIST_DIR,
        emptyOutDir: false,
        lib: {
          entry: swEntry,
          formats: ['es'],
          fileName: () => 'background/service-worker.js',
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
    });
  }

  for (const name of CONTENT_SCRIPTS) {
    const entry = path.join(ROOT_DIR, `src/content/${name}.ts`);
    if (!fs.existsSync(entry)) continue;
    await build({
      root: ROOT_DIR,
      configFile: false,
      publicDir: false,
      define: {
        'process.env.NODE_ENV': JSON.stringify('production'),
      },
      build: {
        outDir: DIST_DIR,
        emptyOutDir: false,
        lib: {
          entry,
          name: `QrStudio_${name.replace(/-/g, '_')}`,
          formats: ['iife'],
          fileName: () => `content/${name}.js`,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
    });
  }

  console.log('Extension build complete.');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
