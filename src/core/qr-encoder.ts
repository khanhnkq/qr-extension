import QRCodeStyling, { type Gradient, type Options } from 'qr-code-styling';
import type { QrStyleConfig } from './types';

export const DEFAULT_QR_STYLE: QrStyleConfig = {
  foreground: '#18181B',
  gradientTo: '#0F766E',
  useGradient: false,
  background: '#FFFFFF',
  transparentBg: false,
  dotStyle: 'square',
  cornerSquareStyle: 'square',
  cornerDotStyle: 'square',
  errorCorrectionLevel: 'M',
  logoDataUrl: '',
  logoSize: 0.22,
  margin: 8,
};

/**
 * Returns a copy of `style` with `errorCorrectionLevel` forced to `'H'`
 * whenever a center logo is configured so the QR remains scannable.
 */
export function normalizeStyleForQr(style: QrStyleConfig): QrStyleConfig {
  const hasLogo = style.logoDataUrl.trim().length > 0;
  return {
    ...style,
    errorCorrectionLevel: hasLogo ? 'H' : style.errorCorrectionLevel,
  };
}

function buildForegroundPaint(style: QrStyleConfig): { color?: string; gradient?: Gradient } {
  if (style.useGradient) {
    return {
      gradient: {
        type: 'linear',
        rotation: Math.PI / 4,
        colorStops: [
          { offset: 0, color: style.foreground },
          { offset: 1, color: style.gradientTo },
        ],
      },
    };
  }
  return { color: style.foreground };
}

function buildQrOptions(
  content: string,
  style: QrStyleConfig,
  sizePx: number,
  drawType: 'svg' | 'canvas',
): Options {
  const normalized = normalizeStyleForQr(style);
  const paint = buildForegroundPaint(normalized);
  const logoUrl = normalized.logoDataUrl.trim();

  return {
    type: drawType,
    width: sizePx,
    height: sizePx,
    margin: normalized.margin,
    data: content,
    image: logoUrl.length > 0 ? logoUrl : undefined,
    qrOptions: {
      errorCorrectionLevel: normalized.errorCorrectionLevel,
    },
    imageOptions: {
      hideBackgroundDots: true,
      imageSize: normalized.logoSize,
      margin: 4,
      crossOrigin: 'anonymous',
    },
    dotsOptions: {
      type: normalized.dotStyle,
      ...paint,
    },
    cornersSquareOptions: {
      type: normalized.cornerSquareStyle,
      ...paint,
    },
    cornersDotOptions: {
      type: normalized.cornerDotStyle,
      ...paint,
    },
    backgroundOptions: {
      color: normalized.transparentBg ? 'transparent' : normalized.background,
    },
  };
}

/**
 * Instantiates a configured `QRCodeStyling` renderer for preview or export.
 */
export function createQrInstance(
  content: string,
  style: QrStyleConfig,
  sizePx: number,
  drawType: 'svg' | 'canvas' = 'svg',
): QRCodeStyling {
  return new QRCodeStyling(buildQrOptions(content, style, sizePx, drawType));
}

/**
 * Renders `content` with `style` into a PNG or SVG `Blob` at `sizePx`.
 */
export async function renderQrBlob(
  content: string,
  style: QrStyleConfig,
  format: 'png' | 'svg',
  sizePx: number,
): Promise<Blob> {
  if (content.trim().length === 0) {
    throw new Error('QR content must not be empty');
  }

  const drawType = format === 'svg' ? 'svg' : 'canvas';
  const instance = createQrInstance(content, style, sizePx, drawType);
  const raw = await instance.getRawData(format);

  if (!raw) {
    throw new Error(`Failed to render QR ${format.toUpperCase()} blob`);
  }
  if (raw instanceof Blob) {
    return raw;
  }

  const mimeType = format === 'svg' ? 'image/svg+xml' : 'image/png';
  return new Blob([new Uint8Array(raw)], { type: mimeType });
}
