import jsQR from 'jsqr';
import type { CropRect, DecodedQrResult, DecodedQrSource } from './types';
import { isSafeOpenableUrl } from './url-safety';

export type { CropRect } from './types';

export interface DetectedBarcodeLike {
  rawValue?: string;
}

export interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcodeLike[]>;
}

const MIN_CSS_CROP_PX = 8;
const MAX_DECODE_DIMENSION = 1600;
const DEFAULT_SVG_SIZE_PX = 512;

/**
 * Scales a CSS-pixel crop rectangle by `devicePixelRatio` and clamps it to the
 * source image bounds. Returns `null` when the CSS selection is `< 8px` wide or tall.
 */
export function cropAndScaleRect(
  rect: CropRect,
  imageWidth: number,
  imageHeight: number,
): { sx: number; sy: number; sw: number; sh: number } | null {
  if (
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    !Number.isFinite(rect.x) ||
    !Number.isFinite(rect.y) ||
    rect.width < MIN_CSS_CROP_PX ||
    rect.height < MIN_CSS_CROP_PX ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return null;
  }

  const dpr =
    Number.isFinite(rect.devicePixelRatio) && rect.devicePixelRatio > 0 ? rect.devicePixelRatio : 1;

  const rawSx = Math.round(rect.x * dpr);
  const rawSy = Math.round(rect.y * dpr);
  const rawEx = Math.round((rect.x + rect.width) * dpr);
  const rawEy = Math.round((rect.y + rect.height) * dpr);

  const sx = Math.max(0, Math.min(imageWidth, rawSx));
  const sy = Math.max(0, Math.min(imageHeight, rawSy));
  const ex = Math.max(0, Math.min(imageWidth, rawEx));
  const ey = Math.max(0, Math.min(imageHeight, rawEy));

  const sw = ex - sx;
  const sh = ey - sy;

  if (sw <= 0 || sh <= 0) {
    return null;
  }

  return { sx, sy, sw, sh };
}

function getDefaultBarcodeDetector(): BarcodeDetectorLike | undefined {
  const ctor = (
    globalThis as {
      BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
    }
  ).BarcodeDetector;

  if (typeof ctor !== 'function') {
    return undefined;
  }

  try {
    return new ctor({ formats: ['qr_code'] });
  } catch {
    return undefined;
  }
}

function buildDecodedResults(texts: string[], source: DecodedQrSource): DecodedQrResult[] {
  const seen = new Set<string>();
  const results: DecodedQrResult[] = [];

  for (const raw of texts) {
    if (!raw || seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    results.push({
      text: raw,
      format: 'qr_code',
      source,
      isSafeUrl: isSafeOpenableUrl(raw),
    });
  }

  return results;
}

function downscaleImageData(imageData: ImageData, maxDim: number): ImageData {
  const { width, height, data } = imageData;
  const scale = maxDim / Math.max(width, height);
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const out = new Uint8ClampedArray(targetWidth * targetHeight * 4);

  for (let y = 0; y < targetHeight; y += 1) {
    const srcY = Math.min(height - 1, Math.floor((y * height) / targetHeight));
    for (let x = 0; x < targetWidth; x += 1) {
      const srcX = Math.min(width - 1, Math.floor((x * width) / targetWidth));
      const srcIdx = (srcY * width + srcX) * 4;
      const dstIdx = (y * targetWidth + x) * 4;
      out[dstIdx] = data[srcIdx] ?? 0;
      out[dstIdx + 1] = data[srcIdx + 1] ?? 0;
      out[dstIdx + 2] = data[srcIdx + 2] ?? 0;
      out[dstIdx + 3] = data[srcIdx + 3] ?? 255;
    }
  }

  return { data: out, width: targetWidth, height: targetHeight, colorSpace: 'srgb' } as ImageData;
}

function invertImageLuminance(imageData: ImageData): Uint8ClampedArray {
  const { data } = imageData;
  const inverted = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    const inv = 255 - lum;
    inverted[i] = inv;
    inverted[i + 1] = inv;
    inverted[i + 2] = inv;
    inverted[i + 3] = 255;
  }
  return inverted;
}

function decodeWithJsQr(imageData: ImageData): string[] {
  const attempt = (target: ImageData): string | null => {
    const direct = jsQR(target.data, target.width, target.height, {
      inversionAttempts: 'attemptBoth',
    });
    if (direct?.data) {
      return direct.data;
    }
    const inverted = invertImageLuminance(target);
    const invPass = jsQR(inverted, target.width, target.height, {
      inversionAttempts: 'dontInvert',
    });
    return invPass?.data ?? null;
  };

  const primary = attempt(imageData);
  if (primary) {
    return [primary];
  }

  if (Math.max(imageData.width, imageData.height) > MAX_DECODE_DIMENSION) {
    const scaled = downscaleImageData(imageData, MAX_DECODE_DIMENSION);
    const retry = attempt(scaled);
    if (retry) {
      return [retry];
    }
  }

  return [];
}

/**
 * Decodes QR codes from raw `ImageData` using `BarcodeDetector` first (when
 * available or injected) and falling back to `jsQR` with dark-mode inversion
 * and oversized-image downscale retries.
 */
export async function decodeImageData(
  imageData: ImageData,
  source: DecodedQrSource,
  barcodeDetector?: BarcodeDetectorLike,
): Promise<DecodedQrResult[]> {
  if (
    imageData.width <= 0 ||
    imageData.height <= 0 ||
    imageData.data.length < imageData.width * imageData.height * 4
  ) {
    return [];
  }

  const detector = barcodeDetector ?? getDefaultBarcodeDetector();
  if (detector) {
    try {
      const detected = await detector.detect(imageData);
      const texts = detected
        .map((item) => item.rawValue ?? '')
        .filter((value) => value.length > 0);
      if (texts.length > 0) {
        return buildDecodedResults(texts, source);
      }
    } catch {
      // Fall back to jsQR when native BarcodeDetector throws or is unsupported.
    }
  }

  const jsQrTexts = decodeWithJsQr(imageData);
  return buildDecodedResults(jsQrTexts, source);
}

function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Invalid data URL');
  }
  const header = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const isBase64 = header.endsWith(';base64');
  const mimeType = (isBase64 ? header.slice(0, -7) : header) || 'application/octet-stream';

  if (!isBase64) {
    let decodedPayload = payload;
    try {
      decodedPayload = decodeURIComponent(payload);
    } catch {
      decodedPayload = payload;
    }
    return new Blob([decodedPayload], { type: mimeType });
  }

  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function inputToBlob(input: Blob | string): Promise<Blob> {
  if (typeof input !== 'string') {
    return input;
  }
  if (input.startsWith('data:')) {
    return dataUrlToBlob(input);
  }
  const response = await fetch(input);
  if (!response.ok) {
    throw new Error(`Failed to fetch image: ${response.status}`);
  }
  return response.blob();
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for decoding'));
    img.src = url;
  });
}

function createCanvasAndContext(width: number, height: number): {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
} {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      return { ctx };
    }
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      return { ctx };
    }
  }
  throw new Error('2D canvas context is unavailable');
}

async function rasterizeBlobToImageData(blob: Blob, crop?: CropRect): Promise<ImageData | null> {
  const isSvg = blob.type.toLowerCase().includes('svg');

  if (!isSvg && typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      const box = crop
        ? cropAndScaleRect(crop, bitmap.width, bitmap.height)
        : { sx: 0, sy: 0, sw: bitmap.width, sh: bitmap.height };
      if (!box) {
        return null;
      }
      const { ctx } = createCanvasAndContext(box.sw, box.sh);
      ctx.drawImage(bitmap, box.sx, box.sy, box.sw, box.sh, 0, 0, box.sw, box.sh);
      return ctx.getImageData(0, 0, box.sw, box.sh);
    } finally {
      bitmap.close();
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadHtmlImage(objectUrl);
    const imgWidth = img.naturalWidth || img.width || DEFAULT_SVG_SIZE_PX;
    const imgHeight = img.naturalHeight || img.height || DEFAULT_SVG_SIZE_PX;
    const box = crop
      ? cropAndScaleRect(crop, imgWidth, imgHeight)
      : { sx: 0, sy: 0, sw: imgWidth, sh: imgHeight };
    if (!box) {
      return null;
    }
    const { ctx } = createCanvasAndContext(box.sw, box.sh);
    ctx.drawImage(img, box.sx, box.sy, box.sw, box.sh, 0, 0, box.sw, box.sh);
    return ctx.getImageData(0, 0, box.sw, box.sh);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Decodes QR codes from a `Blob`, `data:` URL, `blob:` URL, or image URL
 * (supporting PNG, JPG, WebP, and SVG rasterization plus optional DPR cropping).
 */
export async function decodeBlobOrDataUrl(
  input: Blob | string,
  source: DecodedQrSource,
  crop?: CropRect,
): Promise<DecodedQrResult[]> {
  if (crop && (crop.width < MIN_CSS_CROP_PX || crop.height < MIN_CSS_CROP_PX)) {
    return [];
  }

  const blob = await inputToBlob(input);
  const imageData = await rasterizeBlobToImageData(blob, crop);
  if (!imageData) {
    return [];
  }

  return decodeImageData(imageData, source);
}
