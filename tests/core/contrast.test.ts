import { describe, expect, test } from 'vitest';
import {
  computeContrastRatio,
  evaluateQrReadability,
  parseHexColor,
} from '../../src/core/contrast';
import type { QrStyleConfig } from '../../src/core/types';

const defaultStyle: QrStyleConfig = {
  foreground: '#18181B',
  gradientTo: '#18181B',
  useGradient: false,
  background: '#FFFFFF',
  transparentBg: false,
  dotStyle: 'square',
  cornerSquareStyle: 'square',
  cornerDotStyle: 'square',
  errorCorrectionLevel: 'M',
  logoDataUrl: '',
  logoSize: 0.2,
  margin: 16,
};

describe('parseHexColor', () => {
  test('parses 6-digit and 3-digit hex strings', () => {
    expect(parseHexColor('#18181B')).toEqual({ r: 24, g: 24, b: 27 });
    expect(parseHexColor('#fff')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseHexColor('  #09c  ')).toEqual({ r: 0, g: 153, b: 204 });
    expect(parseHexColor('000000')).toEqual({ r: 0, g: 0, b: 0 });
  });

  test('returns null for invalid hex strings', () => {
    expect(parseHexColor('')).toBeNull();
    expect(parseHexColor('#12')).toBeNull();
    expect(parseHexColor('#12345')).toBeNull();
    expect(parseHexColor('#GGGGGG')).toBeNull();
    expect(parseHexColor('rgb(0, 0, 0)')).toBeNull();
  });
});

describe('computeContrastRatio', () => {
  test('computes WCAG relative luminance contrast ratio', () => {
    expect(computeContrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(computeContrastRatio('#fff', '#000')).toBeCloseTo(21, 5);
    expect(computeContrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(computeContrastRatio('#18181B', '#FFFFFF')).toBeGreaterThan(15);
    expect(computeContrastRatio('#D4D4D8', '#FFFFFF')).toBeCloseTo(
      computeContrastRatio('#FFFFFF', '#D4D4D8'),
      5,
    );
  });
});

describe('evaluateQrReadability', () => {
  test('returns no warnings for high-contrast default config', () => {
    const res = evaluateQrReadability(defaultStyle);
    expect(res.contrastRatio).toBeGreaterThan(15);
    expect(res.warnings).toEqual([]);
  });

  test('flags low contrast < 3:1 and oversized logo > 0.30', () => {
    const warn = evaluateQrReadability({
      ...defaultStyle,
      foreground: '#D4D4D8',
      background: '#FFFFFF',
      logoDataUrl: 'data:image/png;base64,abc',
      logoSize: 0.38,
    });
    expect(warn.contrastRatio).toBeLessThan(3);
    expect(warn.warnings).toContain('low-contrast');
    expect(warn.warnings).toContain('oversized-logo');
  });

  test('does not flag oversized-logo at 0.30 or when no logo is set', () => {
    const atBoundary = evaluateQrReadability({
      ...defaultStyle,
      logoDataUrl: 'data:image/png;base64,abc',
      logoSize: 0.3,
    });
    expect(atBoundary.warnings).not.toContain('oversized-logo');

    const noLogo = evaluateQrReadability({
      ...defaultStyle,
      logoDataUrl: '',
      logoSize: 0.4,
    });
    expect(noLogo.warnings).not.toContain('oversized-logo');
  });

  test('flags transparent-dark-risk when transparentBg is true and foreground is light', () => {
    const lightFg = evaluateQrReadability({
      ...defaultStyle,
      foreground: '#F4F4F5',
      transparentBg: true,
    });
    expect(lightFg.warnings).toContain('transparent-dark-risk');

    const darkFg = evaluateQrReadability({
      ...defaultStyle,
      foreground: '#18181B',
      background: '#18181B',
      transparentBg: true,
    });
    expect(darkFg.warnings).toEqual([]);
  });

  test('checks gradientTo against background for low-contrast and transparent-dark-risk when useGradient is true', () => {
    const gradLowContrast = evaluateQrReadability({
      ...defaultStyle,
      foreground: '#18181B',
      gradientTo: '#E4E4E7',
      useGradient: true,
      background: '#FFFFFF',
      transparentBg: false,
    });
    expect(gradLowContrast.contrastRatio).toBeLessThan(3);
    expect(gradLowContrast.warnings).toContain('low-contrast');

    const gradTransparentRisk = evaluateQrReadability({
      ...defaultStyle,
      foreground: '#18181B',
      gradientTo: '#F4F4F5',
      useGradient: true,
      transparentBg: true,
    });
    expect(gradTransparentRisk.warnings).toContain('transparent-dark-risk');

    const gradDisabled = evaluateQrReadability({
      ...defaultStyle,
      foreground: '#18181B',
      gradientTo: '#F4F4F5',
      useGradient: false,
      background: '#FFFFFF',
      transparentBg: true,
    });
    expect(gradDisabled.warnings).toEqual([]);
  });
});
