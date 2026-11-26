import { addHistoryEntry } from '../core/storage';
import type { DecodedQrResult, RuntimeMessage } from '../core/types';
import { isSafeOpenableUrl } from '../core/url-safety';

export const OFFSCREEN_DOCUMENT_PATH = 'src/offscreen/offscreen.html';
export const SNIP_PAGE_PATH = 'src/snip/snip.html';
export const STUDIO_PAGE_PATH = 'src/studio/studio.html';
export const SNIP_OVERLAY_SCRIPT = 'content/snip-overlay.js';
export const RESULT_WIDGET_SCRIPT = 'content/result-widget.js';

export const CAPTURE_BUSY_KEY = 'captureBusy';
export const PENDING_SNIP_KEY = 'pendingSnipScreenshot';
export const STUDIO_DRAFT_KEY = 'studioDraftContent';
export const CAPTURE_LOCK_TTL_MS = 15_000;

export type TabAccessKind = 'scriptable' | 'pdf-or-embed' | 'restricted';

export interface SnipStartResult {
  mode: 'overlay' | 'snip-tab' | 'blocked';
  reason?: string;
}

export interface CaptureLockState {
  busy: boolean;
  acquiredAt: number;
}

interface OffscreenDecodeReply {
  ok?: boolean;
  results?: DecodedQrResult[];
  error?: string;
}

const RESTRICTED_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'edge:',
  'about:',
  'devtools:',
  'view-source:',
]);

const MAX_LABEL_LENGTH = 64;

let offscreenCreatePromise: Promise<void> | null = null;
let captureQueue: Promise<void> = Promise.resolve();

/**
 * Formats QR text into a single-line history or modal label capped at 64 chars.
 */
export function buildHistoryLabel(content: string): string {
  const singleLine = content.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= MAX_LABEL_LENGTH) {
    return singleLine || 'QR Code';
  }
  return `${singleLine.slice(0, MAX_LABEL_LENGTH - 3)}...`;
}

function normalizeDecodedResults(results: DecodedQrResult[]): DecodedQrResult[] {
  return results.map((item) => ({
    ...item,
    isSafeUrl: Boolean(item.isSafeUrl) && isSafeOpenableUrl(item.text),
  }));
}

async function saveScannedResults(results: DecodedQrResult[]): Promise<void> {
  for (const item of results) {
    await addHistoryEntry({
      kind: 'scanned',
      content: item.text,
      label: buildHistoryLabel(item.text),
    });
  }
}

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

async function createOffscreenIfNeeded(): Promise<void> {
  if (typeof chrome.runtime.getContexts === 'function') {
    const contextType = (chrome.runtime.ContextType?.OFFSCREEN_DOCUMENT ??
      'OFFSCREEN_DOCUMENT') as chrome.runtime.ContextType;
    const contexts = await chrome.runtime.getContexts({
      contextTypes: [contextType],
    });
    if (contexts.length > 0) {
      return;
    }
  }

  const reason = (chrome.offscreen.Reason?.DOM_SCRAPING ??
    'DOM_SCRAPING') as chrome.offscreen.Reason;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_DOCUMENT_PATH,
    reasons: [reason],
    justification:
      'Decode QR codes from images or cropped screenshots and render quick QR previews locally.',
  });
}

/**
 * Ensures at most one MV3 offscreen document exists using a single-flight
 * in-process promise mutex combined with `chrome.runtime.getContexts`.
 */
export async function ensureOffscreenDocument(): Promise<void> {
  if (!offscreenCreatePromise) {
    offscreenCreatePromise = (async () => {
      try {
        await createOffscreenIfNeeded();
      } finally {
        offscreenCreatePromise = null;
      }
    })();
  }
  await offscreenCreatePromise;
}

function isActiveCaptureLock(value: unknown, now = Date.now()): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const lock = value as Partial<CaptureLockState>;
  return (
    lock.busy === true &&
    typeof lock.acquiredAt === 'number' &&
    now - lock.acquiredAt < CAPTURE_LOCK_TTL_MS
  );
}

/**
 * Clears any stale or malformed capture lock from `chrome.storage.session`
 * so an MV3 service worker termination mid-capture never wedges future snips.
 */
export async function clearStaleCaptureLock(): Promise<void> {
  const state = await chrome.storage.session.get(CAPTURE_BUSY_KEY);
  if (state[CAPTURE_BUSY_KEY] !== undefined && !isActiveCaptureLock(state[CAPTURE_BUSY_KEY])) {
    await chrome.storage.session.remove(CAPTURE_BUSY_KEY);
  }
}

async function withCaptureLock<T>(task: () => Promise<T>): Promise<T> {
  const previous = captureQueue;
  let releaseQueue!: () => void;
  captureQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });

  await previous;
  try {
    const state = await chrome.storage.session.get(CAPTURE_BUSY_KEY);
    if (isActiveCaptureLock(state[CAPTURE_BUSY_KEY])) {
      throw new Error('Screen capture already in progress.');
    }

    const lock: CaptureLockState = { busy: true, acquiredAt: Date.now() };
    await chrome.storage.session.set({ [CAPTURE_BUSY_KEY]: lock });
    try {
      return await task();
    } finally {
      await chrome.storage.session.remove(CAPTURE_BUSY_KEY);
    }
  } finally {
    releaseQueue();
  }
}

/**
 * Captures the visible tab as a PNG data URL while serializing concurrent captures.
 */
export async function captureTabScreenshot(windowId?: number): Promise<string> {
  return withCaptureLock(async () => {
    if (typeof windowId === 'number') {
      return chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    }
    return chrome.tabs.captureVisibleTab({ format: 'png' });
  });
}

/**
 * Injects the shared result widget content script and dispatches a UI message.
 */
export async function injectAndNotifyTab(tabId: number, payload: RuntimeMessage): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: [RESULT_WIDGET_SCRIPT],
  });
  await chrome.tabs.sendMessage(tabId, payload);
}

/**
 * Persists optional studio draft text in session storage and opens `studio.html`.
 */
export async function openStudioTab(content?: string): Promise<void> {
  if (typeof content === 'string') {
    await chrome.storage.session.set({ [STUDIO_DRAFT_KEY]: content });
  }
  await chrome.tabs.create({
    url: chrome.runtime.getURL(STUDIO_PAGE_PATH),
  });
}

/**
 * Starts a region snip for `tab`, injecting `content/snip-overlay.js` on
 * scriptable pages and falling back to `captureVisibleTab` + `snip.html` for
 * PDF viewers or pages where script injection is blocked.
 */
export async function startRegionSnipForTab(tab: chrome.tabs.Tab): Promise<SnipStartResult> {
  if (typeof tab.id !== 'number') {
    return { mode: 'blocked', reason: 'No active tab available.' };
  }

  const access = classifyTabAccess(tab.url);
  if (access === 'restricted') {
    return {
      mode: 'blocked',
      reason: 'Chrome internal and Web Store pages block extension capture.',
    };
  }

  if (access === 'scriptable') {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: [SNIP_OVERLAY_SCRIPT],
      });
      return { mode: 'overlay' };
    } catch {
      // Fall back to visible-tab screenshot capture when scripting fails.
    }
  }

  let wrotePendingSnip = false;
  try {
    const dataUrl = await captureTabScreenshot(tab.windowId);
    await chrome.storage.session.set({
      [PENDING_SNIP_KEY]: {
        dataUrl,
        tabId: tab.id,
        pageUrl: tab.url ?? '',
        createdAt: Date.now(),
      },
    });
    wrotePendingSnip = true;
    await chrome.tabs.create({
      url: chrome.runtime.getURL(SNIP_PAGE_PATH),
    });
    return { mode: 'snip-tab' };
  } catch (error) {
    if (wrotePendingSnip) {
      await chrome.storage.session.remove(PENDING_SNIP_KEY).catch(() => undefined);
    }
    return {
      mode: 'blocked',
      reason:
        error instanceof Error
          ? error.message
          : 'Unable to capture screen on this page.',
    };
  }
}

/**
 * Sends a decode request to the offscreen document, saves scanned history, and
 * shows the toast widget on the target tab without rejecting if the tab closed.
 */
export async function decodeViaOffscreenAndNotify(
  message: Extract<RuntimeMessage, { type: 'OFFSCREEN_DECODE' }>,
  tabId: number | undefined,
  emptyFallbackError: string,
): Promise<{ results: DecodedQrResult[]; errorMessage?: string }> {
  let results: DecodedQrResult[] = [];
  let errorMessage: string | undefined;

  try {
    await ensureOffscreenDocument();
    const reply = (await chrome.runtime.sendMessage(message)) as OffscreenDecodeReply | undefined;

    if (reply?.ok && Array.isArray(reply.results)) {
      results = normalizeDecodedResults(reply.results);
    } else {
      errorMessage = reply?.error;
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'Unable to decode image.';
  }

  if (results.length > 0) {
    await saveScannedResults(results);
  } else if (!errorMessage) {
    errorMessage = emptyFallbackError;
  }

  if (typeof tabId === 'number') {
    try {
      await injectAndNotifyTab(tabId, {
        type: 'SHOW_DECODE_TOAST',
        results,
        ...(results.length === 0 && errorMessage ? { error: errorMessage } : {}),
      });
    } catch {
      // Target tab may be closed or restricted; history has already been saved.
    }
  }

  return { results, errorMessage };
}
