import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { readPngHeader, toOpaqueRgb24Png } from './png-rgb.mjs';
import { buildAllScenes } from './store-asset-scenes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'store-assets');
const ICON_SRC = path.join(ROOT_DIR, 'public', 'icons', 'icon-128.png');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

async function main() {
  if (!fs.existsSync(CHROME_PATH)) {
    throw new Error(`Google Chrome binary not found at ${CHROME_PATH}`);
  }
  if (!fs.existsSync(ICON_SRC)) {
    throw new Error(`Missing 128x128 icon at ${ICON_SRC}. Run "npm run generate:icons" first.`);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const iconDst = path.join(OUT_DIR, 'store-icon-128x128.png');
  fs.copyFileSync(ICON_SRC, iconDst);
  const iconHeader = readPngHeader(fs.readFileSync(iconDst));
  if (iconHeader.width !== 128 || iconHeader.height !== 128) {
    throw new Error(`Expected 128x128 icon, got ${iconHeader.width}x${iconHeader.height}`);
  }

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu'],
  });

  try {
    const scenes = buildAllScenes();
    for (const scene of scenes) {
      const page = await browser.newPage({
        viewport: { width: scene.width, height: scene.height },
        deviceScaleFactor: 1,
      });
      await page.setContent(scene.html, { waitUntil: 'load' });
      const rawPng = await page.screenshot({ type: 'png', omitBackground: false });
      await page.close();

      const rgb24Png = toOpaqueRgb24Png(rawPng);
      const outPath = path.join(OUT_DIR, scene.filename);
      fs.writeFileSync(outPath, rgb24Png);

      const header = readPngHeader(rgb24Png);
      if (header.width !== scene.width || header.height !== scene.height || header.colorType !== 2) {
        throw new Error(
          `Asset ${scene.filename} failed validation: ${header.width}x${header.height} colorType=${header.colorType}`,
        );
      }
      console.log(
        `Generated ${path.relative(ROOT_DIR, outPath)} (${header.width}x${header.height}, 24-bit RGB, ${rgb24Png.length} bytes)`,
      );
    }
  } finally {
    await browser.close();
  }

  console.log(`Generated complete Chrome Web Store assets suite in ${path.relative(ROOT_DIR, OUT_DIR)}/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
