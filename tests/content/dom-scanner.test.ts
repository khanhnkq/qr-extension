import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as qrDecoder from '../../src/core/qr-decoder';
import {
  DOM_SCANNER_BATCH_SIZE,
  collectCandidateElements,
  registerDomScanner,
  scanPageForQrs,
  serializeSvgMarkup,
} from '../../src/content/dom-scanner';

interface RectSpec {
  width: number;
  height: number;
  left?: number;
  top?: number;
}

function mockElementRect(el: Element, rect: RectSpec): void {
  const left = rect.left ?? 0;
  const top = rect.top ?? 0;
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: left,
    y: top,
    left,
    top,
    right: left + rect.width,
    bottom: top + rect.height,
    width: rect.width,
    height: rect.height,
    toJSON: () => ({}),
  } as DOMRect);
}

function makeFakeImageData(marker: number, width = 100, height = 100): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  data[0] = marker;
  data[3] = 255;
  return {
    data,
    width,
    height,
    colorSpace: 'srgb',
  } as ImageData;
}

describe('dom-scanner', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  test('prioritizes square >=24px elements, excludes tiny/hidden elements, and caps at 80', () => {
    for (let i = 0; i < 5; i += 1) {
      const icon = document.createElement('img');
      icon.src = `https://example.com/icon-${i}.png`;
      mockElementRect(icon, { width: 16, height: 16 });
      document.body.appendChild(icon);
    }

    const hiddenImg = document.createElement('img');
    hiddenImg.src = 'https://example.com/hidden.png';
    hiddenImg.style.display = 'none';
    mockElementRect(hiddenImg, { width: 140, height: 140 });
    document.body.appendChild(hiddenImg);

    const invisibleSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    invisibleSvg.style.visibility = 'hidden';
    mockElementRect(invisibleSvg, { width: 120, height: 120 });
    document.body.appendChild(invisibleSvg);

    const wideBanner = document.createElement('img');
    wideBanner.src = 'https://example.com/banner.png';
    mockElementRect(wideBanner, { width: 300, height: 40 });
    document.body.appendChild(wideBanner);

    const nearSquareImg = document.createElement('img');
    nearSquareImg.src = 'https://example.com/near-square.png';
    mockElementRect(nearSquareImg, { width: 120, height: 100 });
    document.body.appendChild(nearSquareImg);

    const squareCanvas = document.createElement('canvas');
    squareCanvas.width = 150;
    squareCanvas.height = 150;
    mockElementRect(squareCanvas, { width: 150, height: 150 });
    document.body.appendChild(squareCanvas);

    const squareSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    mockElementRect(squareSvg, { width: 100, height: 100 });
    document.body.appendChild(squareSvg);

    for (let i = 0; i < 100; i += 1) {
      const extra = document.createElement('img');
      extra.src = `https://example.com/extra-${i}.png`;
      mockElementRect(extra, { width: 120, height: 120 });
      document.body.appendChild(extra);
    }

    const candidates = collectCandidateElements(document, 80);

    expect(candidates).toHaveLength(80);
    expect(candidates.some((c) => c.element === hiddenImg)).toBe(false);
    expect(candidates.some((c) => c.element === invisibleSvg)).toBe(false);
    expect(candidates.some((c) => c.element === wideBanner)).toBe(false);
    expect(candidates.some((c) => c.element === squareCanvas)).toBe(true);
    expect(candidates.some((c) => c.element === squareSvg)).toBe(true);
    expect(candidates[0].aspectScore).toBeLessThanOrEqual(0.35);
    expect(candidates[0].aspectScore).toBe(0);
    expect(candidates.every((c) => c.aspectScore <= 0.35)).toBe(true);
  });

  test('includes non-square >=24px elements after square ones when under cap', () => {
    const wideBanner = document.createElement('img');
    wideBanner.src = 'https://example.com/banner.png';
    mockElementRect(wideBanner, { width: 300, height: 40 });
    document.body.appendChild(wideBanner);

    const squareImg = document.createElement('img');
    squareImg.src = 'https://example.com/qr.png';
    mockElementRect(squareImg, { width: 120, height: 120 });
    document.body.appendChild(squareImg);

    const candidates = collectCandidateElements(document, 80);

    expect(candidates).toHaveLength(2);
    expect(candidates[0].element).toBe(squareImg);
    expect(candidates[0].aspectScore).toBe(0);
    expect(candidates[1].element).toBe(wideBanner);
    expect(candidates[1].aspectScore).toBeGreaterThan(0.35);
  });

  test('scans candidates in batches of 12 per requestAnimationFrame and handles tainted + svg + canvas', async () => {
    expect(DOM_SCANNER_BATCH_SIZE).toBe(12);

    const rafCallbacks: FrameRequestCallback[] = [];
    const rafSpy = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallbacks.push(cb);
        queueMicrotask(() => cb(performance.now()));
        return rafCallbacks.length;
      });

    // 1. Canvas candidate with valid QR
    const qrCanvas = document.createElement('canvas');
    qrCanvas.width = 120;
    qrCanvas.height = 120;
    mockElementRect(qrCanvas, { width: 120, height: 120 });
    const qrCanvasCtx = {
      getImageData: vi.fn(() => makeFakeImageData(11, 120, 120)),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(qrCanvas, 'getContext').mockReturnValue(qrCanvasCtx);
    document.body.appendChild(qrCanvas);

    // 2. Tainted cross-origin img candidate
    const taintedImg = document.createElement('img');
    taintedImg.src = 'https://third-party.example/qr.png';
    Object.defineProperty(taintedImg, 'complete', { value: true });
    Object.defineProperty(taintedImg, 'naturalWidth', { value: 128 });
    Object.defineProperty(taintedImg, 'naturalHeight', { value: 128 });
    mockElementRect(taintedImg, { left: 40, top: 60, width: 128, height: 128 });
    document.body.appendChild(taintedImg);

    // 3. Same-origin img candidate with valid QR
    const cleanImg = document.createElement('img');
    cleanImg.src = 'https://example.com/clean-qr.png';
    Object.defineProperty(cleanImg, 'complete', { value: true });
    Object.defineProperty(cleanImg, 'naturalWidth', { value: 100 });
    Object.defineProperty(cleanImg, 'naturalHeight', { value: 100 });
    mockElementRect(cleanImg, { width: 100, height: 100 });
    document.body.appendChild(cleanImg);

    // 4. SVG candidate with valid QR (and duplicate of cleanImg to verify dedup)
    const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgEl.setAttribute('width', '96');
    svgEl.setAttribute('height', '96');
    mockElementRect(svgEl, { width: 96, height: 96 });
    document.body.appendChild(svgEl);

    // 5. Add 22 more imgs so total = 26 candidates (3 batches: 12 + 12 + 2)
    for (let i = 0; i < 22; i += 1) {
      const filler = document.createElement('img');
      filler.src = `https://example.com/filler-${i}.png`;
      Object.defineProperty(filler, 'complete', { value: true });
      Object.defineProperty(filler, 'naturalWidth', { value: 64 });
      Object.defineProperty(filler, 'naturalHeight', { value: 64 });
      mockElementRect(filler, { width: 64, height: 64 });
      document.body.appendChild(filler);
    }

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        let lastDrawnSource: unknown = null;
        const tempCtx = {
          drawImage: vi.fn((src: unknown) => {
            lastDrawnSource = src;
          }),
          getImageData: vi.fn(() => {
            if (lastDrawnSource === taintedImg) {
              throw new DOMException('Tainted canvases may not be exported.', 'SecurityError');
            }
            if (lastDrawnSource === cleanImg) {
              return makeFakeImageData(22, 100, 100);
            }
            if (
              lastDrawnSource &&
              typeof (lastDrawnSource as { src?: unknown }).src === 'string' &&
              (lastDrawnSource as { src: string }).src.startsWith('blob:')
            ) {
              return makeFakeImageData(33, 96, 96);
            }
            return makeFakeImageData(0, 64, 64);
          }),
        } as unknown as CanvasRenderingContext2D;
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(tempCtx);
      }
      return el;
    });

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-svg-url');
    URL.revokeObjectURL = vi.fn();

    const OriginalImage = globalThis.Image;
    class MockImage {
      public onload: (() => void) | null = null;
      public onerror: (() => void) | null = null;
      public width = 96;
      public height = 96;
      public naturalWidth = 96;
      public naturalHeight = 96;
      private _src = '';

      get src(): string {
        return this._src;
      }

      set src(value: string) {
        this._src = value;
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    const decodeSpy = vi
      .spyOn(qrDecoder, 'decodeImageData')
      .mockImplementation(async (imageData, source) => {
        const marker = imageData.data[0];
        if (marker === 11) {
          return [
            {
              text: 'https://qr.example/from-canvas',
              format: 'qr_code',
              source,
              isSafeUrl: true,
            },
          ];
        }
        if (marker === 22) {
          return [
            {
              text: 'https://qr.example/from-img',
              format: 'qr_code',
              source,
              isSafeUrl: true,
            },
          ];
        }
        if (marker === 33) {
          return [
            {
              text: 'https://qr.example/from-svg',
              format: 'qr_code',
              source,
              isSafeUrl: true,
            },
            {
              text: 'https://qr.example/from-img',
              format: 'qr_code',
              source,
              isSafeUrl: true,
            },
          ];
        }
        return [];
      });

    try {
      const outcome = await scanPageForQrs(document);

      expect(rafSpy).toHaveBeenCalledTimes(2);
      expect(decodeSpy).toHaveBeenCalled();
      expect(outcome.taintedCount).toBe(1);
      expect(outcome.taintedCandidates).toEqual([
        {
          kind: 'img',
          src: 'https://third-party.example/qr.png',
          rect: { x: 40, y: 60, width: 128, height: 128 },
          tainted: true,
        },
      ]);
      expect(outcome.results).toEqual([
        {
          text: 'https://qr.example/from-canvas',
          format: 'qr_code',
          source: 'dom',
          isSafeUrl: true,
        },
        {
          text: 'https://qr.example/from-img',
          format: 'qr_code',
          source: 'dom',
          isSafeUrl: true,
        },
        {
          text: 'https://qr.example/from-svg',
          format: 'qr_code',
          source: 'dom',
          isSafeUrl: true,
        },
      ]);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-svg-url');
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      globalThis.Image = OriginalImage;
    }
  });

  test('registerDomScanner guards against duplicate listeners and replies to SCAN_PAGE_QRS', async () => {
    const flag = '__qrStudioDomScannerRegistered';
    delete (globalThis as Record<string, unknown>)[flag];

    const addListener = vi.fn();
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        onMessage: { addListener },
      },
    };

    try {
      registerDomScanner();
      registerDomScanner();
      expect(addListener).toHaveBeenCalledTimes(1);

      const listener = addListener.mock.calls[0][0] as (
        msg: { type: string },
        sender: unknown,
        sendResponse: (resp: unknown) => void,
      ) => boolean;

      const sendResponse = vi.fn();
      expect(listener({ type: 'OTHER_MSG' }, {}, sendResponse)).toBe(false);
      expect(listener({ type: 'SCAN_PAGE_QRS' }, {}, sendResponse)).toBe(true);

      await vi.waitFor(() => {
        expect(sendResponse).toHaveBeenCalledWith({
          ok: true,
          results: [],
          taintedCount: 0,
          taintedCandidates: [],
        });
      });
    } finally {
      delete (globalThis as Record<string, unknown>)[flag];
      delete (globalThis as { chrome?: unknown }).chrome;
    }
  });

  test('serializeSvgMarkup overwrites width="100%" and width="33" to >=256px while preserving or synthesizing viewBox, and scanPageForQrs rasterizes tiny SVG at >=256px', async () => {
    const responsiveSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    responsiveSvg.setAttribute('width', '100%');
    responsiveSvg.setAttribute('height', '100%');
    responsiveSvg.setAttribute('viewBox', '0 0 33 33');

    const serializedResponsive = serializeSvgMarkup(responsiveSvg, 120, 120);
    const parsedResponsive = new DOMParser()
      .parseFromString(serializedResponsive, 'image/svg+xml')
      .documentElement;
    expect(parsedResponsive.getAttribute('viewBox')).toBe('0 0 33 33');
    expect(Number(parsedResponsive.getAttribute('width'))).toBeGreaterThanOrEqual(256);
    expect(Number(parsedResponsive.getAttribute('height'))).toBeGreaterThanOrEqual(256);

    const tinySvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    tinySvg.setAttribute('width', '33');
    tinySvg.setAttribute('height', '33');

    const serializedTiny = serializeSvgMarkup(tinySvg, 33, 33);
    const parsedTiny = new DOMParser()
      .parseFromString(serializedTiny, 'image/svg+xml')
      .documentElement;
    expect(parsedTiny.getAttribute('viewBox')).toBe('0 0 33 33');
    expect(Number(parsedTiny.getAttribute('width'))).toBeGreaterThanOrEqual(256);
    expect(Number(parsedTiny.getAttribute('height'))).toBeGreaterThanOrEqual(256);

    const wideSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    wideSvg.setAttribute('width', '66');
    wideSvg.setAttribute('height', '33');

    const serializedWide = serializeSvgMarkup(wideSvg, 66, 33);
    const parsedWide = new DOMParser()
      .parseFromString(serializedWide, 'image/svg+xml')
      .documentElement;
    expect(parsedWide.getAttribute('viewBox')).toBe('0 0 66 33');
    const wideW = Number(parsedWide.getAttribute('width'));
    const wideH = Number(parsedWide.getAttribute('height'));
    expect(wideH).toBeGreaterThanOrEqual(256);
    expect(wideW).toBe(wideH * 2);

    // Also verify scanPageForQrs draws onto canvas at >=256px even when Image.naturalWidth is 33
    mockElementRect(tinySvg, { width: 100, height: 100 });
    document.body.appendChild(tinySvg);

    const drawnSizes: Array<{ w: number; h: number }> = [];
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        const tempCtx = {
          drawImage: vi.fn((_src: unknown, _x: number, _y: number, w: number, h: number) => {
            drawnSizes.push({ w, h });
          }),
          getImageData: vi.fn((_x: number, _y: number, w: number, h: number) =>
            makeFakeImageData(0, w, h),
          ),
        } as unknown as CanvasRenderingContext2D;
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(tempCtx);
      }
      return el;
    });

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:tiny-svg');
    URL.revokeObjectURL = vi.fn();

    const OriginalImage = globalThis.Image;
    class TinyMockImage {
      public onload: (() => void) | null = null;
      public onerror: (() => void) | null = null;
      public naturalWidth = 33;
      public naturalHeight = 33;
      private _src = '';
      get src(): string {
        return this._src;
      }
      set src(v: string) {
        this._src = v;
        queueMicrotask(() => this.onload?.());
      }
    }
    globalThis.Image = TinyMockImage as unknown as typeof Image;
    vi.spyOn(qrDecoder, 'decodeImageData').mockResolvedValue([]);

    try {
      await scanPageForQrs(document);
      expect(drawnSizes).toHaveLength(1);
      expect(drawnSizes[0].w).toBeGreaterThanOrEqual(256);
      expect(drawnSizes[0].h).toBeGreaterThanOrEqual(256);
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      globalThis.Image = OriginalImage;
    }
  });
});
