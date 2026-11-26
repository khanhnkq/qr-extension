import type {
  QrCornerStyle,
  QrDotStyle,
  QrErrorCorrection,
  QrStyleConfig,
} from './types';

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

const VALID_DOT_STYLES = new Set<QrDotStyle>([
  'square',
  'dots',
  'rounded',
  'extra-rounded',
  'classy',
  'classy-rounded',
]);

const VALID_CORNER_STYLES = new Set<QrCornerStyle>(['square', 'dot', 'extra-rounded']);
const VALID_ECC_LEVELS = new Set<QrErrorCorrection>(['L', 'M', 'Q', 'H']);

function pickNonEmptyString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

/**
 * Sanitizes an untrusted or partial style object against `DEFAULT_QR_STYLE` so
 * missing or malformed persisted fields never crash rendering or contrast checks.
 */
export function sanitizeQrStyle(raw: unknown): QrStyleConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_QR_STYLE };
  }

  const candidate = raw as Partial<Record<keyof QrStyleConfig, unknown>>;

  return {
    foreground: pickNonEmptyString(candidate.foreground, DEFAULT_QR_STYLE.foreground),
    gradientTo: pickNonEmptyString(candidate.gradientTo, DEFAULT_QR_STYLE.gradientTo),
    useGradient:
      typeof candidate.useGradient === 'boolean'
        ? candidate.useGradient
        : DEFAULT_QR_STYLE.useGradient,
    background: pickNonEmptyString(candidate.background, DEFAULT_QR_STYLE.background),
    transparentBg:
      typeof candidate.transparentBg === 'boolean'
        ? candidate.transparentBg
        : DEFAULT_QR_STYLE.transparentBg,
    dotStyle: VALID_DOT_STYLES.has(candidate.dotStyle as QrDotStyle)
      ? (candidate.dotStyle as QrDotStyle)
      : DEFAULT_QR_STYLE.dotStyle,
    cornerSquareStyle: VALID_CORNER_STYLES.has(candidate.cornerSquareStyle as QrCornerStyle)
      ? (candidate.cornerSquareStyle as QrCornerStyle)
      : DEFAULT_QR_STYLE.cornerSquareStyle,
    cornerDotStyle: VALID_CORNER_STYLES.has(candidate.cornerDotStyle as QrCornerStyle)
      ? (candidate.cornerDotStyle as QrCornerStyle)
      : DEFAULT_QR_STYLE.cornerDotStyle,
    errorCorrectionLevel: VALID_ECC_LEVELS.has(candidate.errorCorrectionLevel as QrErrorCorrection)
      ? (candidate.errorCorrectionLevel as QrErrorCorrection)
      : DEFAULT_QR_STYLE.errorCorrectionLevel,
    logoDataUrl:
      typeof candidate.logoDataUrl === 'string'
        ? candidate.logoDataUrl
        : DEFAULT_QR_STYLE.logoDataUrl,
    logoSize:
      typeof candidate.logoSize === 'number' &&
      Number.isFinite(candidate.logoSize) &&
      candidate.logoSize > 0 &&
      candidate.logoSize <= 1
        ? candidate.logoSize
        : DEFAULT_QR_STYLE.logoSize,
    margin:
      typeof candidate.margin === 'number' &&
      Number.isFinite(candidate.margin) &&
      candidate.margin >= 0
        ? candidate.margin
        : DEFAULT_QR_STYLE.margin,
  };
}

/**
 * Returns a copy of `style` with `errorCorrectionLevel` forced to `'H'`
 * whenever a center logo is configured so the QR remains scannable.
 */
export function normalizeStyleForQr(style: QrStyleConfig): QrStyleConfig {
  const safe = sanitizeQrStyle(style);
  const hasLogo = safe.logoDataUrl.trim().length > 0;
  return {
    ...safe,
    errorCorrectionLevel: hasLogo ? 'H' : safe.errorCorrectionLevel,
  };
}
