import { decodeImageData } from '../core/qr-decoder';
import type { DecodedQrResult, DomQrCandidate, RuntimeMessage } from '../core/types';

export const DOM_SCANNER_BATCH_SIZE = 12;
const DEFAULT_MAX_CANDIDATES = 80;
const MIN_ELEMENT_SIZE_PX = 24;
const MAX_SQUARE_ASPECT_DIFF = 0.35;
const MAX_RASTER_DIMENSION_PX = 1600;
const MIN_SVG_RASTER_PX = 256;
const DEFAULT_SVG_SIZE_PX = 512;
const SCANNER_FLAG = '__qrStudioDomScannerRegistered';

export type DomCandidateKind = 'img' | 'canvas' | 'svg';

export interface DomScanCandidate {
  kind: DomCandidateKind;
  aspectScore: number;
  element: Element;
}

export interface DomScanOutcome {
  results: DecodedQrResult[];
  taintedCount: number;
  taintedCandidates: DomQrCandidate[];
}

export type DomScannerResponse =
  | {
      ok: true;
      results: DecodedQrResult[];
      taintedCount: number;
      taintedCandidates: DomQrCandidate[];
    }
  | {
      ok: false;
      results: DecodedQrResult[];
      taintedCount: number;
      taintedCandidates: DomQrCandidate[];
      error: string;
    };

function isElementVisible(doc: Document, el: Element, rect: DOMRect): boolean {
  if (rect.width < MIN_ELEMENT_SIZE_PX || rect.height < MIN_ELEMENT_SIZE_PX) {
    return false;
  }

  if (el.hasAttribute('hidden')) {
    return false;
  }

  const style = doc.defaultView?.getComputedStyle(el);
  if (style) {
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse'
    ) {
      return false;
    }
    if (style.opacity !== '' && Number.parseFloat(style.opacity) === 0) {
      return false;
    }
  }

  return true;
}

function getCandidateKind(el: Element): DomCandidateKind | null {
  const tag = el.tagName.toLowerCase();
  if (tag === 'img' || tag === 'canvas' || tag === 'svg') {
    return tag;
  }
  return null;
}

/**
 * Collects visible `<img>`, `<canvas>`, and `<svg>` elements `>= 24px` in both
 * dimensions, prioritizing near-square aspect ratios (`abs(1 - w/h) <= 0.35`)
 * and capping the returned list at `maxCandidates`.
 */
export function collectCandidateElements(
  doc: Document,
  maxCandidates = DEFAULT_MAX_CANDIDATES,
): DomScanCandidate[] {
  if (maxCandidates <= 0) {
    return [];
  }

  const candidates: DomScanCandidate[] = [];
  const elements = doc.querySelectorAll('img, canvas, svg');

  for (const el of elements) {
    const kind = getCandidateKind(el);
    if (!kind) {
      continue;
    }
    if (kind === 'svg' && el.parentElement?.closest('svg')) {
      continue;
    }

    const rect = el.getBoundingClientRect();
    if (!isElementVisible(doc, el, rect)) {
      continue;
    }

    const aspectScore = Math.abs(1 - rect.width / rect.height);
    candidates.push({ kind, aspectScore, element: el });
  }

  candidates.sort((a, b) => {
    const aSquare = a.aspectScore <= MAX_SQUARE_ASPECT_DIFF ? 0 : 1;
    const bSquare = b.aspectScore <= MAX_SQUARE_ASPECT_DIFF ? 0 : 1;
    if (aSquare !== bSquare) {
      return aSquare - bSquare;
    }
    return a.aspectScore - b.aspectScore;
  });

  return candidates.slice(0, maxCandidates);
}

function nextAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function isTaintSecurityError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { name?: unknown; message?: unknown };
  if (err.name === 'SecurityError') {
    return true;
  }
  if (typeof err.message === 'string') {
    return /taint|security|cross-origin|insecure/i.test(err.message);
  }
  return false;
}

function clampRasterSize(rawWidth: number, rawHeight: number): { width: number; height: number } {
  const width = Math.max(1, Math.round(rawWidth));
  const height = Math.max(1, Math.round(rawHeight));
  const maxDim = Math.max(width, height);
  if (maxDim <= MAX_RASTER_DIMENSION_PX) {
    return { width, height };
  }
  const scale = MAX_RASTER_DIMENSION_PX / maxDim;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function extractCanvasImageData(canvas: HTMLCanvasElement): ImageData | null {
  if (canvas.width <= 0 || canvas.height <= 0) {
    return null;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function drawSourceToImageData(
  doc: Document,
  source: CanvasImageSource,
  rawWidth: number,
  rawHeight: number,
): ImageData | null {
  const { width, height } = clampRasterSize(rawWidth, rawHeight);
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }

  ctx.drawImage(source, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

function extractImgImageData(doc: Document, img: HTMLImageElement): ImageData | null {
  if (!img.complete) {
    return null;
  }
  const hasSource = Boolean(img.currentSrc || img.getAttribute('src'));
  if (!hasSource && img.naturalWidth === 0) {
    return null;
  }

  const rect = img.getBoundingClientRect();
  const rawWidth = img.naturalWidth > 0 ? img.naturalWidth : rect.width;
  const rawHeight = img.naturalHeight > 0 ? img.naturalHeight : rect.height;
  if (rawWidth <= 0 || rawHeight <= 0) {
    return null;
  }

  return drawSourceToImageData(doc, img, rawWidth, rawHeight);
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load serialized SVG image.'));
    img.src = url;
  });
}

function parseNumericSvgLength(attr: string | null): number | null {
  if (!attr) {
    return null;
  }
  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i.exec(attr);
  if (!match) {
    return null;
  }
  const value = Number.parseFloat(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function computeCrispSvgSize(
  rawWidth: number,
  rawHeight: number,
): { width: number; height: number } {
  const safeW = rawWidth > 0 ? rawWidth : DEFAULT_SVG_SIZE_PX;
  const safeH = rawHeight > 0 ? rawHeight : DEFAULT_SVG_SIZE_PX;
  const minSide = Math.min(safeW, safeH);
  if (minSide < MIN_SVG_RASTER_PX) {
    const upscale = MIN_SVG_RASTER_PX / minSide;
    return clampRasterSize(
      Math.max(MIN_SVG_RASTER_PX, Math.round(safeW * upscale)),
      Math.max(MIN_SVG_RASTER_PX, Math.round(safeH * upscale)),
    );
  }
  return clampRasterSize(safeW, safeH);
}

/**
 * Serializes an `<svg>` node into standalone markup with a preserved or
 * synthesized `viewBox` and explicit crisp pixel `width`/`height` (`>= 256`).
 */
export function serializeSvgMarkup(svg: Element, width: number, height: number): string {
  const clone = svg.cloneNode(true) as Element;

  const existingViewBox = clone.getAttribute('viewBox');
  const origW = parseNumericSvgLength(clone.getAttribute('width'));
  const origH = parseNumericSvgLength(clone.getAttribute('height'));
  if (!existingViewBox || existingViewBox.trim().length === 0) {
    const vbW = origW ?? (width > 0 ? Math.round(width) : DEFAULT_SVG_SIZE_PX);
    const vbH = origH ?? (height > 0 ? Math.round(height) : DEFAULT_SVG_SIZE_PX);
    clone.setAttribute('viewBox', `0 0 ${vbW} ${vbH}`);
  }

  const { width: targetW, height: targetH } = computeCrispSvgSize(width, height);
  clone.setAttribute('width', String(targetW));
  clone.setAttribute('height', String(targetH));

  if (typeof XMLSerializer !== 'undefined') {
    if (clone.namespaceURI !== 'http://www.w3.org/2000/svg' && !clone.getAttribute('xmlns')) {
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    return new XMLSerializer().serializeToString(clone);
  }
  if (!clone.getAttribute('xmlns')) {
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  return clone.outerHTML;
}

async function extractSvgImageData(doc: Document, svg: Element): Promise<ImageData | null> {
  const rect = svg.getBoundingClientRect();
  const baseW =
    rect.width > 0
      ? rect.width
      : (parseNumericSvgLength(svg.getAttribute('width')) ?? DEFAULT_SVG_SIZE_PX);
  const baseH =
    rect.height > 0
      ? rect.height
      : (parseNumericSvgLength(svg.getAttribute('height')) ?? DEFAULT_SVG_SIZE_PX);
  const { width: targetW, height: targetH } = computeCrispSvgSize(baseW, baseH);
  const markup = serializeSvgMarkup(svg, targetW, targetH);

  const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageFromUrl(objectUrl);
    const drawWidth = img.naturalWidth > targetW ? img.naturalWidth : targetW;
    const drawHeight = img.naturalHeight > targetH ? img.naturalHeight : targetH;
    return drawSourceToImageData(doc, img, drawWidth, drawHeight);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function buildTaintedCandidate(candidate: DomScanCandidate): DomQrCandidate {
  const r = candidate.element.getBoundingClientRect();
  const x = typeof r.x === 'number' ? r.x : r.left;
  const y = typeof r.y === 'number' ? r.y : r.top;
  let src: string | undefined;
  if (candidate.kind === 'img') {
    const img = candidate.element as HTMLImageElement;
    const resolved = img.currentSrc || img.src || img.getAttribute('src') || '';
    if (resolved.trim().length > 0) {
      src = resolved;
    }
  }
  return {
    kind: candidate.kind,
    ...(src ? { src } : {}),
    rect: { x, y, width: r.width, height: r.height },
    tainted: true,
  };
}

async function extractCandidateImageData(
  doc: Document,
  candidate: DomScanCandidate,
): Promise<ImageData | null> {
  switch (candidate.kind) {
    case 'canvas':
      return extractCanvasImageData(candidate.element as HTMLCanvasElement);
    case 'img':
      return extractImgImageData(doc, candidate.element as HTMLImageElement);
    case 'svg':
      return extractSvgImageData(doc, candidate.element);
  }
}

/**
 * Scans candidate DOM elements in `requestAnimationFrame` batches of 12,
 * decoding QR codes locally and counting CORS-tainted elements cleanly.
 */
export async function scanPageForQrs(doc: Document = document): Promise<DomScanOutcome> {
  const candidates = collectCandidateElements(doc, DEFAULT_MAX_CANDIDATES);
  const results: DecodedQrResult[] = [];
  const seenTexts = new Set<string>();
  const taintedCandidates: DomQrCandidate[] = [];
  let taintedCount = 0;

  for (let start = 0; start < candidates.length; start += DOM_SCANNER_BATCH_SIZE) {
    if (start > 0) {
      await nextAnimationFrame();
    }

    const batch = candidates.slice(start, start + DOM_SCANNER_BATCH_SIZE);
    for (const candidate of batch) {
      let imageData: ImageData | null = null;
      try {
        imageData = await extractCandidateImageData(doc, candidate);
      } catch (error) {
        if (isTaintSecurityError(error)) {
          taintedCount += 1;
          taintedCandidates.push(buildTaintedCandidate(candidate));
        }
        continue;
      }

      if (!imageData) {
        continue;
      }

      try {
        const decoded = await decodeImageData(imageData, 'dom');
        for (const item of decoded) {
          if (!item.text || seenTexts.has(item.text)) {
            continue;
          }
          seenTexts.add(item.text);
          results.push(item);
        }
      } catch {
        // Ignore individual element decode errors so remaining candidates still scan.
      }
    }
  }

  return { results, taintedCount, taintedCandidates };
}

/**
 * Registers the `SCAN_PAGE_QRS` runtime listener once per page injection.
 */
export function registerDomScanner(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) {
    return;
  }

  const globalFlags = globalThis as Record<string, unknown>;
  if (globalFlags[SCANNER_FLAG]) {
    return;
  }
  globalFlags[SCANNER_FLAG] = true;

  chrome.runtime.onMessage.addListener(
    (
      message: RuntimeMessage | undefined,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: DomScannerResponse) => void,
    ) => {
      if (!message || message.type !== 'SCAN_PAGE_QRS') {
        return false;
      }

      void (async () => {
        try {
          const { results, taintedCount, taintedCandidates } = await scanPageForQrs(document);
          sendResponse({ ok: true, results, taintedCount, taintedCandidates });
        } catch (error) {
          sendResponse({
            ok: false,
            results: [],
            taintedCount: 0,
            taintedCandidates: [],
            error: error instanceof Error ? error.message : 'Unable to scan page.',
          });
        }
      })();

      return true;
    },
  );
}

registerDomScanner();
