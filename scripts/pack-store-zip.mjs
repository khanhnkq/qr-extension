import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const OUTPUT_ZIP_PATH = path.join(RELEASE_DIR, 'qr-studio-cws.zip');

const REQUIRED_LOCALES = ['en', 'vi', 'es', 'pt_BR', 'ja', 'ko', 'zh_CN', 'de', 'fr'];

const REQUIRED_LOCALE_KEYS = [
  'extName',
  'extShortName',
  'extDescription',
  'extActionTitle',
  'cmdOpenPopup',
  'cmdRegionSnip',
  'menuParent',
  'menuDecodeImage',
  'menuCreateLink',
  'menuCreateSelection',
  'menuCreatePage',
  'menuSnipScreen',
];

const LOCALE_CHAR_LIMITS = {
  extName: 75,
  extShortName: 12,
  extDescription: 132,
};

const REQUIRED_DIST_FILES = [
  'manifest.json',
  ...REQUIRED_LOCALES.map((locale) => `_locales/${locale}/messages.json`),
  'icons/icon-16.png',
  'icons/icon-32.png',
  'icons/icon-48.png',
  'icons/icon-128.png',
  'src/popup/popup.html',
  'src/studio/studio.html',
  'src/snip/snip.html',
  'src/offscreen/offscreen.html',
  'background/service-worker.js',
  'content/dom-scanner.js',
  'content/snip-overlay.js',
  'content/result-widget.js',
];

const EXCLUDED_NAMES = new Set([
  '.git',
  'node_modules',
  'docs',
  'tests',
  'CHROMEWEBSTORE.md',
  'PRIVACY.md',
  'store-assets',
  '.env',
  '.superpowers',
  '.DS_Store',
]);

function isExcludedRelativePath(relPosixPath) {
  const segments = relPosixPath.split('/').filter(Boolean);
  return segments.some(
    (segment) => EXCLUDED_NAMES.has(segment) || segment.startsWith('.env.'),
  );
}

function assertLocaleMessagesValid(locale, rawJson) {
  const messages = JSON.parse(rawJson);
  for (const key of REQUIRED_LOCALE_KEYS) {
    const value = messages[key]?.message;
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`Locale "${locale}" is missing non-empty message for key "${key}"`);
    }
    const maxLen = LOCALE_CHAR_LIMITS[key];
    if (typeof maxLen === 'number' && value.length > maxLen) {
      throw new Error(
        `Locale "${locale}" key "${key}" exceeds ${maxLen} chars (${value.length}): "${value}"`,
      );
    }
  }
}

function assertDistValid() {
  if (!fs.existsSync(DIST_DIR) || !fs.statSync(DIST_DIR).isDirectory()) {
    throw new Error(`Build output directory not found: ${DIST_DIR}. Run "npm run build" first.`);
  }

  for (const relPath of REQUIRED_DIST_FILES) {
    const absPath = path.join(DIST_DIR, relPath);
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      throw new Error(`Missing required extension asset in dist/: ${relPath}`);
    }
    if (fs.statSync(absPath).size === 0) {
      throw new Error(`Required extension asset in dist/ is empty: ${relPath}`);
    }
  }

  for (const locale of REQUIRED_LOCALES) {
    const rawLocale = fs.readFileSync(
      path.join(DIST_DIR, `_locales/${locale}/messages.json`),
      'utf8',
    );
    assertLocaleMessagesValid(locale, rawLocale);
  }

  const manifestRaw = fs.readFileSync(path.join(DIST_DIR, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  if (manifest.manifest_version !== 3) {
    throw new Error(`Expected manifest_version 3, received ${manifest.manifest_version}`);
  }

  const referencedPaths = [
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
    manifest.action?.default_popup,
    manifest.background?.service_worker,
  ].filter((entry) => typeof entry === 'string');

  for (const refPath of referencedPaths) {
    const absPath = path.join(DIST_DIR, refPath);
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      throw new Error(`Manifest references missing file in dist/: ${refPath}`);
    }
  }
}

function collectDistFiles(dir, prefix = '') {
  const collected = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  for (const entry of entries) {
    const relPosixPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (isExcludedRelativePath(relPosixPath)) {
      continue;
    }
    const absPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collected.push(...collectDistFiles(absPath, relPosixPath));
    } else if (entry.isFile()) {
      collected.push({ relPosixPath, absPath });
    }
  }
  return collected;
}

async function verifyArchive(zipBuffer) {
  const archive = await JSZip.loadAsync(zipBuffer);
  const entryNames = Object.keys(archive.files).filter((name) => !archive.files[name].dir);

  for (const entryName of entryNames) {
    if (isExcludedRelativePath(entryName)) {
      throw new Error(`Excluded path leaked into store zip: ${entryName}`);
    }
  }

  for (const relPath of REQUIRED_DIST_FILES) {
    const fileEntry = archive.file(relPath);
    if (!fileEntry) {
      throw new Error(`Verified zip is missing required entry: ${relPath}`);
    }
    const data = await fileEntry.async('nodebuffer');
    if (data.length === 0) {
      throw new Error(`Verified zip entry is empty: ${relPath}`);
    }
    if (relPath.startsWith('_locales/') && relPath.endsWith('/messages.json')) {
      const locale = relPath.split('/')[1];
      assertLocaleMessagesValid(locale, data.toString('utf8'));
    }
  }

  return entryNames.length;
}

async function main() {
  assertDistValid();

  const files = collectDistFiles(DIST_DIR);
  const zip = new JSZip();

  for (const { relPosixPath, absPath } of files) {
    zip.file(relPosixPath, fs.readFileSync(absPath));
  }

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_ZIP_PATH, zipBuffer);

  const writtenBuffer = fs.readFileSync(OUTPUT_ZIP_PATH);
  const verifiedFileCount = await verifyArchive(writtenBuffer);

  console.log(
    `Store ZIP created and verified: ${path.relative(ROOT_DIR, OUTPUT_ZIP_PATH)} (${verifiedFileCount} files, ${writtenBuffer.length} bytes)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
