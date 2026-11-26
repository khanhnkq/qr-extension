/**
 * Normalizes a candidate URL string and returns its canonical `href` only when
 * the protocol is strictly `http:` or `https:`.
 */
export function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Returns true when `raw` parses as an `http:` or `https:` URL safe to open.
 */
export function isSafeOpenableUrl(raw: string): boolean {
  return normalizeHttpUrl(raw) !== null;
}
