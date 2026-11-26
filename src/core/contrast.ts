import type { QrStyleConfig } from './types';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export type ReadabilityWarning =
  | 'low-contrast'
  | 'oversized-logo'
  | 'transparent-dark-risk';

export interface ReadabilityEvaluation {
  contrastRatio: number;
  warnings: ReadabilityWarning[];
}

const MIN_CONTRAST_RATIO = 3;
const MAX_SAFE_LOGO_RATIO = 0.3;
const LIGHT_LUMINANCE_THRESHOLD = 0.5;

/**
 * Parses a 3-digit or 6-digit hex color string (with or without leading `#`).
 * Returns `null` when the input is not a valid hex color.
 */
export function parseHexColor(hex: string): RgbColor | null {
  const cleaned = hex.trim().replace(/^#/, '');

  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    return { r, g, b };
  }

  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    return { r, g, b };
  }

  return null;
}

function linearizeChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function computeRelativeLuminance(rgb: RgbColor): number {
  const r = linearizeChannel(rgb.r);
  const g = linearizeChannel(rgb.g);
  const b = linearizeChannel(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Computes the WCAG 2.x contrast ratio `(L1 + 0.05) / (L2 + 0.05)` between two
 * hex colors. Returns `1` if either color cannot be parsed.
 */
export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const fg = parseHexColor(fgHex);
  const bg = parseHexColor(bgHex);
  if (!fg || !bg) {
    return 1;
  }

  const lumFg = computeRelativeLuminance(fg);
  const lumBg = computeRelativeLuminance(bg);
  const lighter = Math.max(lumFg, lumBg);
  const darker = Math.min(lumFg, lumBg);

  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Evaluates a `QrStyleConfig` for common scanning readability hazards.
 */
export function evaluateQrReadability(style: QrStyleConfig): ReadabilityEvaluation {
  const contrastRatio = computeContrastRatio(style.foreground, style.background);
  const warnings: ReadabilityWarning[] = [];

  if (!style.transparentBg && contrastRatio < MIN_CONTRAST_RATIO) {
    warnings.push('low-contrast');
  }

  if (style.logoDataUrl.trim().length > 0 && style.logoSize > MAX_SAFE_LOGO_RATIO) {
    warnings.push('oversized-logo');
  }

  if (style.transparentBg) {
    const fg = parseHexColor(style.foreground);
    if (fg && computeRelativeLuminance(fg) > LIGHT_LUMINANCE_THRESHOLD) {
      warnings.push('transparent-dark-risk');
    }
  }

  return { contrastRatio, warnings };
}
