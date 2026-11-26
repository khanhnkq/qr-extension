export type TabAccessKind = 'scriptable' | 'pdf-or-embed' | 'restricted';

const RESTRICTED_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'edge:',
  'about:',
  'devtools:',
  'view-source:',
]);

/**
 * Classifies whether a tab URL supports content-script injection, requires
 * the screenshot-based PDF/embed snip fallback, or is blocked by Chrome.
 */
export function classifyTabAccess(url?: string): TabAccessKind {
  if (!url || url.trim().length === 0) {
    return 'restricted';
  }

  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return 'restricted';
  }

  const protocol = parsed.protocol.toLowerCase();
  if (RESTRICTED_PROTOCOLS.has(protocol)) {
    return 'restricted';
  }

  const hostname = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname.toLowerCase();

  if (
    hostname === 'chromewebstore.google.com' ||
    (hostname === 'chrome.google.com' && pathname.startsWith('/webstore'))
  ) {
    return 'restricted';
  }

  if (pathname.endsWith('.pdf')) {
    return 'pdf-or-embed';
  }

  if (protocol === 'http:' || protocol === 'https:') {
    return 'scriptable';
  }

  return 'restricted';
}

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
