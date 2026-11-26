import { decodeImageData } from '../core/qr-decoder';
import type { DecodedQrResult, RuntimeMessage } from '../core/types';

export const DOM_SCANNER_BATCH_SIZE = 12;
const DEFAULT_MAX_CANDIDATES = 80;
const MIN_ELEMENT_SIZE_PX = 24;
const MAX_SQUARE_ASPECT_DIFF = 0.35;
const MAX_RASTER_DIMENSION_PX = 1600;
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
}

export type DomScannerResponse =
  | { ok: true; results: DecodedQrResult[]; taintedCount: number }
  | { ok: false; results: DecodedQrResult[]; taintedCount: number; error: string };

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

function serializeSvgMarkup(svg: Element, width: number, height: number): string {
  const clone = svg.cloneNode(true) as Element;
  if (!clone.getAttribute('xmlns')) {
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  if (!clone.getAttribute('width')) {
    clone.setAttribute('width', String(width));
  }
  if (!clone.getAttribute('height')) {
    clone.setAttribute('height', String(height));
  }

  if (typeof XMLSerializer !== 'undefined') {
    return new XMLSerializer().serializeToString(clone);
  }
  return clone.outerHTML;
}

async function extractSvgImageData(doc: Document, svg: Element): Promise<ImageData | null> {
  const rect = svg.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width) || DEFAULT_SVG_SIZE_PX);
  const height = Math.max(1, Math.round(rect.height) || DEFAULT_SVG_SIZE_PX);
  const markup = serializeSvgMarkup(svg, width, height);

  const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await loadImageFromUrl(objectUrl);
    const targetWidth = img.naturalWidth > 0 ? img.naturalWidth : width;
    const targetHeight = img.naturalHeight > 0 ? img.naturalHeight : height;
    return drawSourceToImageData(doc, img, targetWidth, targetHeight);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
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

  return { results, taintedCount };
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
          const { results, taintedCount } = await scanPageForQrs(document);
          sendResponse({ ok: true, results, taintedCount });
        } catch (error) {
          sendResponse({
            ok: false,
            results: [],
            taintedCount: 0,
            error: error instanceof Error ? error.message : 'Unable to scan page.',
          });
        }
      })();

      return true;
    },
  );
}

registerDomScanner();
