import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/icons');
const SIZES = [16, 32, 48, 128];

const COLORS = {
  white: [255, 255, 255, 255],
  border: [228, 228, 231, 255], // #E4E4E7 Zinc 200
  ink: [24, 24, 27, 255], // #18181B Zinc 900
  accent: [15, 118, 110, 255], // #0F766E Teal 700
  transparent: [0, 0, 0, 0],
};

// Precompute CRC32 lookup table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0 (None)
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function signedDistRoundedRect(px, py, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hw = (x1 - x0) / 2 - r;
  const hh = (y1 - y0) / 2 - r;
  const dx = Math.max(Math.abs(px - cx) - hw, 0);
  const dy = Math.max(Math.abs(py - cy) - hh, 0);
  return Math.hypot(dx, dy) - r;
}

function inBox(u, v, x, y, w, h) {
  return u >= x && u < x + w && v >= y && v < y + h;
}

/**
 * Sample a normalized [0, 16) x [0, 16) QR Studio geometric mark.
 * Crisp module coordinates:
 * - Outer card: [0.5, 15.5) with radius 2.5
 * - Top-left finder [2..7, 2..7] with #0F766E center [3.75..5.25]
 * - Top-right finder [9..14, 2..7] with #18181B center [10.75..12.25]
 * - Bottom-left finder [2..7, 9..14] with #18181B center [3.75..5.25]
 * - Bottom-right data cluster in [9..14, 9..14]
 */
function sampleIcon(u, v, size) {
  if (size === 16) {
    // Pixel-exact 16x16 grid for maximum legibility at toolbar scale
    const px = Math.floor(u);
    const py = Math.floor(v);
    const isCornerCut =
      (px === 0 || px === 15) && (py === 0 || py === 15);
    if (isCornerCut) return COLORS.transparent;

    const isBorder = px === 0 || px === 15 || py === 0 || py === 15;
    if (isBorder) return COLORS.border;

    // Top-left finder (2..6, 2..6)
    if (px >= 2 && px <= 6 && py >= 2 && py <= 6) {
      if (px === 4 && py === 4) return COLORS.accent;
      if (px === 2 || px === 6 || py === 2 || py === 6) return COLORS.ink;
      return COLORS.white;
    }
    // Top-right finder (9..13, 2..6)
    if (px >= 9 && px <= 13 && py >= 2 && py <= 6) {
      if (px === 11 && py === 4) return COLORS.ink;
      if (px === 9 || px === 13 || py === 2 || py === 6) return COLORS.ink;
      return COLORS.white;
    }
    // Bottom-left finder (2..6, 9..13)
    if (px >= 2 && px <= 6 && py >= 9 && py <= 13) {
      if (px === 4 && py === 11) return COLORS.ink;
      if (px === 2 || px === 6 || py === 9 || py === 13) return COLORS.ink;
      return COLORS.white;
    }
    // Bottom-right data modules
    if (
      (px >= 9 && px <= 10 && py >= 9 && py <= 10) ||
      (px >= 12 && px <= 13 && py >= 12 && py <= 13)
    ) {
      return COLORS.accent;
    }
    if (
      (px === 12 && py === 9) ||
      (px === 13 && py === 9) ||
      (px === 9 && py === 12) ||
      (px === 9 && py === 13) ||
      (px === 11 && py === 11)
    ) {
      return COLORS.ink;
    }
    return COLORS.white;
  }

  // Smooth vector sampling on 16x16 coordinate space for 32/48/128
  const cardDist = signedDistRoundedRect(u, v, 0.5, 0.5, 15.5, 15.5, 2.5);
  if (cardDist > 0) return COLORS.transparent;

  const borderThickness = size <= 32 ? 0.55 : 0.42;
  if (cardDist > -borderThickness) return COLORS.border;

  // Finder helper: outer 5x5, cutout 3x3, core 1.6x1.6
  const finders = [
    { x: 2.2, y: 2.2, coreColor: COLORS.accent },
    { x: 8.8, y: 2.2, coreColor: COLORS.ink },
    { x: 2.2, y: 8.8, coreColor: COLORS.ink },
  ];

  for (const f of finders) {
    if (inBox(u, v, f.x, f.y, 5.0, 5.0)) {
      if (inBox(u, v, f.x + 1.65, f.y + 1.65, 1.7, 1.7)) {
        return f.coreColor;
      }
      if (inBox(u, v, f.x + 0.85, f.y + 0.85, 3.3, 3.3)) {
        return COLORS.white;
      }
      return COLORS.ink;
    }
  }

  // Bottom-right geometric data blocks (aligned to 8.8..13.8)
  if (inBox(u, v, 8.8, 8.8, 1.9, 1.9) || inBox(u, v, 11.9, 11.9, 1.9, 1.9)) {
    return COLORS.accent;
  }
  if (
    inBox(u, v, 11.9, 8.8, 1.9, 1.1) ||
    inBox(u, v, 8.8, 11.9, 1.1, 1.9) ||
    inBox(u, v, 10.6, 10.6, 1.1, 1.1)
  ) {
    return COLORS.ink;
  }

  return COLORS.white;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const subSamples = size === 16 ? 1 : 4;
  const invCount = 1 / (subSamples * subSamples);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < subSamples; sy++) {
        for (let sx = 0; sx < subSamples; sx++) {
          const u = ((x + (sx + 0.5) / subSamples) / size) * 16;
          const v = ((y + (sy + 0.5) / subSamples) / size) * 16;
          const c = sampleIcon(u, v, size);
          const alpha = c[3] / 255;
          r += c[0] * alpha;
          g += c[1] * alpha;
          b += c[2] * alpha;
          a += c[3];
        }
      }

      const avgA = Math.round(a * invCount);
      const idx = (y * size + x) * 4;
      if (avgA === 0) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      } else {
        const totalAlpha = (a * invCount) / 255;
        rgba[idx] = Math.min(255, Math.round((r * invCount) / totalAlpha));
        rgba[idx + 1] = Math.min(255, Math.round((g * invCount) / totalAlpha));
        rgba[idx + 2] = Math.min(255, Math.round((b * invCount) / totalAlpha));
        rgba[idx + 3] = avgA;
      }
    }
  }

  return encodeRgbaPng(size, size, rgba);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${path.relative(process.cwd(), outPath)} (${size}x${size}, ${png.length} bytes)`);
}
