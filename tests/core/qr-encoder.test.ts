import { describe, expect, test } from 'vitest';
import {
  DEFAULT_QR_STYLE,
  createQrInstance,
  normalizeStyleForQr,
  renderQrBlob,
} from '../../src/core/qr-encoder';

describe('qr-encoder', () => {
  test('forces errorCorrectionLevel H when logoDataUrl is set', () => {
    const input = {
      ...DEFAULT_QR_STYLE,
      errorCorrectionLevel: 'L' as const,
      logoDataUrl: 'data:image/png;base64,AAA',
    };

    const normalized = normalizeStyleForQr(input);

    expect(normalized.errorCorrectionLevel).toBe('H');
    expect(input.errorCorrectionLevel).toBe('L');
  });

  test('preserves errorCorrectionLevel when logoDataUrl is empty or whitespace', () => {
    const emptyLogo = normalizeStyleForQr({
      ...DEFAULT_QR_STYLE,
      errorCorrectionLevel: 'L',
      logoDataUrl: '',
    });
    const whitespaceLogo = normalizeStyleForQr({
      ...DEFAULT_QR_STYLE,
      errorCorrectionLevel: 'Q',
      logoDataUrl: '   ',
    });

    expect(emptyLogo.errorCorrectionLevel).toBe('L');
    expect(whitespaceLogo.errorCorrectionLevel).toBe('Q');
  });

  test('configures QRCodeStyling instance with gradient, transparent bg, and forced ECC H', () => {
    const qr = createQrInstance(
      'https://example.com',
      {
        ...DEFAULT_QR_STYLE,
        useGradient: true,
        foreground: '#18181B',
        gradientTo: '#0F766E',
        transparentBg: true,
        dotStyle: 'rounded',
        cornerSquareStyle: 'extra-rounded',
        cornerDotStyle: 'dot',
        errorCorrectionLevel: 'L',
        logoDataUrl: 'data:image/png;base64,AAA',
        logoSize: 0.25,
        margin: 12,
      },
      320,
    );

    expect(qr._options.width).toBe(320);
    expect(qr._options.height).toBe(320);
    expect(qr._options.margin).toBe(12);
    expect(qr._options.data).toBe('https://example.com');
    expect(qr._options.qrOptions.errorCorrectionLevel).toBe('H');
    expect(qr._options.dotsOptions.type).toBe('rounded');
    expect(qr._options.dotsOptions.gradient?.colorStops).toEqual([
      { offset: 0, color: '#18181B' },
      { offset: 1, color: '#0F766E' },
    ]);
    expect(qr._options.backgroundOptions.color).toBe('transparent');
    expect(qr._options.image).toBe('data:image/png;base64,AAA');
    expect(qr._options.imageOptions.imageSize).toBe(0.25);
  });

  test('renderQrBlob renders non-empty SVG blob and rejects empty content', async () => {
    const svgBlob = await renderQrBlob('https://example.com/hello', DEFAULT_QR_STYLE, 'svg', 256);

    expect(svgBlob).toBeInstanceOf(Blob);
    expect(svgBlob.type).toBe('image/svg+xml');
    const text = await svgBlob.text();
    expect(text).toContain('<svg');
    expect(text).toContain('</svg>');

    await expect(renderQrBlob('   ', DEFAULT_QR_STYLE, 'svg', 256)).rejects.toThrow();
  });
});
