import { afterEach, describe, expect, test, vi } from 'vitest';
import qrcode from 'qrcode-generator';
import {
  cropAndScaleRect,
  decodeBlobOrDataUrl,
  decodeImageData,
  type BarcodeDetectorLike,
} from '../../src/core/qr-decoder';

function renderQrMatrixToImageData(
  payload: string,
  options: { scale?: number; marginModules?: number; inverted?: boolean } = {},
): ImageData {
  const scale = options.scale ?? 6;
  const margin = options.marginModules ?? 4;
  const inverted = options.inverted ?? false;

  const qr = qrcode(0, 'M');
  qr.addData(payload);
  qr.make();

  const modules = qr.getModuleCount();
  const totalModules = modules + margin * 2;
  const size = totalModules * scale;
  const data = new Uint8ClampedArray(size * size * 4);

  const fg = inverted ? 255 : 0;
  const bg = inverted ? 0 : 255;

  for (let y = 0; y < size; y += 1) {
    const modY = Math.floor(y / scale) - margin;
    for (let x = 0; x < size; x += 1) {
      const modX = Math.floor(x / scale) - margin;
      const isDark =
        modX >= 0 && modY >= 0 && modX < modules && modY < modules ? qr.isDark(modY, modX) : false;
      const value = isDark ? fg : bg;
      const idx = (y * size + x) * 4;
      data[idx] = value;
      data[idx + 1] = value;
      data[idx + 2] = value;
      data[idx + 3] = 255;
    }
  }

  return { data, width: size, height: size, colorSpace: 'srgb' } as ImageData;
}

describe('qr-decoder', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('decodes standard and inverted dark-mode QR pixel matrices via jsQR fallback', async () => {
    const standardImage = renderQrMatrixToImageData('https://example.com/standard');
    const invertedImage = renderQrMatrixToImageData('https://example.com/dark-mode', {
      inverted: true,
    });

    const standardResults = await decodeImageData(standardImage, 'dom');
    const invertedResults = await decodeImageData(invertedImage, 'snip');

    expect(standardResults).toEqual([
      {
        text: 'https://example.com/standard',
        format: 'qr_code',
        source: 'dom',
        isSafeUrl: true,
      },
    ]);
    expect(invertedResults).toEqual([
      {
        text: 'https://example.com/dark-mode',
        format: 'qr_code',
        source: 'snip',
        isSafeUrl: true,
      },
    ]);
  });

  test('marks non-http payloads as isSafeUrl false', async () => {
    const unsafeImage = renderQrMatrixToImageData('javascript:alert(1)');
    const results = await decodeImageData(unsafeImage, 'file');

    expect(results).toEqual([
      {
        text: 'javascript:alert(1)',
        format: 'qr_code',
        source: 'file',
        isSafeUrl: false,
      },
    ]);
  });

  test('prefers BarcodeDetector when available, deduplicates results, and falls back to jsQR on failure', async () => {
    const standardImage = renderQrMatrixToImageData('https://example.com/fallback');
    const detector: BarcodeDetectorLike = {
      detect: vi.fn().mockResolvedValue([
        { rawValue: 'https://native.example/1' },
        { rawValue: 'https://native.example/1' },
        { rawValue: 'data:text/html,hi' },
        { rawValue: '' },
      ]),
    };

    const nativeResults = await decodeImageData(standardImage, 'clipboard', detector);
    expect(nativeResults).toEqual([
      {
        text: 'https://native.example/1',
        format: 'qr_code',
        source: 'clipboard',
        isSafeUrl: true,
      },
      {
        text: 'data:text/html,hi',
        format: 'qr_code',
        source: 'clipboard',
        isSafeUrl: false,
      },
    ]);

    const failingDetector: BarcodeDetectorLike = {
      detect: vi.fn().mockRejectedValue(new Error('detector unavailable')),
    };
    const fallbackResults = await decodeImageData(standardImage, 'dom', failingDetector);
    expect(fallbackResults).toHaveLength(1);
    expect(fallbackResults[0]?.text).toBe('https://example.com/fallback');
  });

  test('downscales oversized > 1600px images and still decodes QR cleanly', async () => {
    const hugeImage = renderQrMatrixToImageData('https://example.com/oversized', { scale: 60 });
    expect(Math.max(hugeImage.width, hugeImage.height)).toBeGreaterThan(1600);

    const results = await decodeImageData(hugeImage, 'file');
    expect(results).toHaveLength(1);
    expect(results[0]?.text).toBe('https://example.com/oversized');
  });

  test('cropAndScaleRect scales by DPR, clamps to bounds, and rejects < 8px drags', () => {
    expect(
      cropAndScaleRect({ x: 10, y: 10, width: 4, height: 40, devicePixelRatio: 2 }, 1000, 1000),
    ).toBeNull();
    expect(
      cropAndScaleRect({ x: 10, y: 10, width: 40, height: 7, devicePixelRatio: 2 }, 1000, 1000),
    ).toBeNull();
    expect(
      cropAndScaleRect({ x: 100, y: 50, width: 200, height: 200, devicePixelRatio: 2 }, 500, 500),
    ).toEqual({ sx: 200, sy: 100, sw: 300, sh: 400 });
    expect(
      cropAndScaleRect({ x: -10, y: -5, width: 50, height: 50, devicePixelRatio: 2 }, 500, 500),
    ).toEqual({ sx: 0, sy: 0, sw: 80, sh: 90 });
    expect(
      cropAndScaleRect({ x: 600, y: 600, width: 50, height: 50, devicePixelRatio: 1 }, 500, 500),
    ).toBeNull();
  });

  test('decodeBlobOrDataUrl returns empty for sub-8px crop and rasterizes cropped image data', async () => {
    const tinyCropResult = await decodeBlobOrDataUrl(
      new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      'snip',
      { x: 0, y: 0, width: 5, height: 20, devicePixelRatio: 2 },
    );
    expect(tinyCropResult).toEqual([]);

    const qrImage = renderQrMatrixToImageData('https://example.com/cropped');
    const mockCtx = {
      drawImage: vi.fn(),
      getImageData: vi.fn().mockReturnValue(qrImage),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => mockCtx,
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    const origCreateImageBitmap = globalThis.createImageBitmap;
    globalThis.createImageBitmap = vi.fn().mockResolvedValue({
      width: 500,
      height: 500,
      close: vi.fn(),
    } as unknown as ImageBitmap);

    try {
      const results = await decodeBlobOrDataUrl(
        new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
        'snip',
        { x: 10, y: 10, width: 100, height: 100, devicePixelRatio: 2 },
      );

      expect(mockCtx.drawImage).toHaveBeenCalledWith(
        expect.anything(),
        20,
        20,
        200,
        200,
        0,
        0,
        200,
        200,
      );
      expect(results).toHaveLength(1);
      expect(results[0]?.text).toBe('https://example.com/cropped');
    } finally {
      globalThis.createImageBitmap = origCreateImageBitmap;
    }
  });

  test('decodeBlobOrDataUrl rasterizes SVG data URLs via HTMLImageElement fallback', async () => {
    const qrImage = renderQrMatrixToImageData('https://example.com/svg-qr');
    const mockCtx = {
      drawImage: vi.fn(),
      getImageData: vi.fn().mockReturnValue(qrImage),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => mockCtx,
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    const createObjectUrlSpy = vi.fn().mockReturnValue('blob:mock-svg');
    const revokeObjectUrlSpy = vi.fn();
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeObjectUrlSpy;

    const origImage = globalThis.Image;
    class MockImage {
      crossOrigin: string | null = null;
      naturalWidth = 0;
      naturalHeight = 0;
      width = 0;
      height = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => {
          this.onload?.();
        });
      }
    }
    globalThis.Image = MockImage as unknown as typeof Image;

    try {
      const results = await decodeBlobOrDataUrl(
        'data:image/svg+xml;charset=utf-8,<svg xmlns="http://www.w3.org/2000/svg" width="100%"></svg>',
        'file',
      );
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-svg');
      expect(mockCtx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 512, 512, 0, 0, 512, 512);
      expect(results).toHaveLength(1);
      expect(results[0]?.text).toBe('https://example.com/svg-qr');
    } finally {
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
      globalThis.Image = origImage;
    }
  });
});
