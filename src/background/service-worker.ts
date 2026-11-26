import { addHistoryEntry, getSettings } from '../core/storage';
import type { CropRect, DecodedQrResult, RuntimeMessage } from '../core/types';
import { isSafeOpenableUrl } from '../core/url-safety';

export const CONTEXT_MENU_IDS = {
  parent: 'qr-parent',
  decodeImage: 'qr-decode-image',
  createLink: 'qr-create-link',
  createSelection: 'qr-create-selection',
  createPage: 'qr-create-page',
  snipScreen: 'qr-snip-screen',
} as const;

export const OFFSCREEN_DOCUMENT_PATH = 'src/offscreen/offscreen.html';
export const SNIP_PAGE_PATH = 'src/snip/snip.html';
export const STUDIO_PAGE_PATH = 'src/studio/studio.html';
export const SNIP_OVERLAY_SCRIPT = 'content/snip-overlay.js';
export const RESULT_WIDGET_SCRIPT = 'content/result-widget.js';

export const CAPTURE_BUSY_KEY = 'captureBusy';
export const PENDING_SNIP_KEY = 'pendingSnipScreenshot';
export const STUDIO_DRAFT_KEY = 'studioDraftContent';

export type TabAccessKind = 'scriptable' | 'pdf-or-embed' | 'restricted';

export interface SnipStartResult {
  mode: 'overlay' | 'snip-tab' | 'blocked';
  reason?: string;
}

export interface ServiceWorkerResponse {
  ok: boolean;
  error?: string;
  mode?: SnipStartResult['mode'];
  results?: DecodedQrResult[];
}

interface OffscreenDecodeReply {
  ok?: boolean;
  results?: DecodedQrResult[];
  error?: string;
}

interface OffscreenRenderReply {
  ok?: boolean;
  dataUrl?: string;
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

function getLocalizedLabel(key: string, fallback: string): string {
  try {
    const localized = chrome.i18n?.getMessage(key);
    return localized && localized.trim().length > 0 ? localized : fallback;
  } catch {
    return fallback;
  }
}

function buildHistoryLabel(content: string): string {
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

async function withCaptureLock<T>(task: () => Promise<T>): Promise<T> {
  const previous = captureQueue;
  let releaseQueue!: () => void;
  captureQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });

  await previous;
  try {
    const state = await chrome.storage.session.get(CAPTURE_BUSY_KEY);
    if (state[CAPTURE_BUSY_KEY] === true) {
      throw new Error('Screen capture already in progress.');
    }

    await chrome.storage.session.set({ [CAPTURE_BUSY_KEY]: true });
    try {
      return await task();
    } finally {
      await chrome.storage.session.set({ [CAPTURE_BUSY_KEY]: false });
    }
  } finally {
    releaseQueue();
  }
}

async function captureTabScreenshot(windowId?: number): Promise<string> {
  return withCaptureLock(async () => {
    if (typeof windowId === 'number') {
      return chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    }
    return chrome.tabs.captureVisibleTab({ format: 'png' });
  });
}

async function injectAndNotifyTab(tabId: number, payload: RuntimeMessage): Promise<void> {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: [RESULT_WIDGET_SCRIPT],
  });
  await chrome.tabs.sendMessage(tabId, payload);
}

async function openStudioTab(content?: string): Promise<void> {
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
    await chrome.tabs.create({
      url: chrome.runtime.getURL(SNIP_PAGE_PATH),
    });
    return { mode: 'snip-tab' };
  } catch (error) {
    return {
      mode: 'blocked',
      reason:
        error instanceof Error
          ? error.message
          : 'Unable to capture screen on this page.',
    };
  }
}

async function decodeViaOffscreenAndNotify(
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
    await injectAndNotifyTab(tabId, {
      type: 'SHOW_DECODE_TOAST',
      results,
      ...(results.length === 0 && errorMessage ? { error: errorMessage } : {}),
    });
  }

  return { results, errorMessage };
}

async function handleSnipComplete(
  cropRect: CropRect,
  sender: chrome.runtime.MessageSender,
): Promise<ServiceWorkerResponse> {
  try {
    const dataUrl = await captureTabScreenshot(sender.tab?.windowId);
    const { results } = await decodeViaOffscreenAndNotify(
      { type: 'OFFSCREEN_DECODE', dataUrl, cropRect, source: 'snip' },
      sender.tab?.id,
      'No valid QR code found in selected region.',
    );
    return { ok: true, results };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to capture screen region.',
    };
  }
}

async function handleDecodeImageMenu(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab,
): Promise<void> {
  if (!info.srcUrl) {
    if (typeof tab?.id === 'number') {
      await injectAndNotifyTab(tab.id, {
        type: 'SHOW_DECODE_TOAST',
        results: [],
        error: 'No image URL available to decode.',
      });
    }
    return;
  }

  await decodeViaOffscreenAndNotify(
    { type: 'OFFSCREEN_DECODE', imageUrl: info.srcUrl, source: 'context-menu' },
    tab?.id,
    'No valid QR code found in image. Try Region Snip instead.',
  );
}

async function handleCreateMenu(
  content: string,
  label: string,
  tab?: chrome.tabs.Tab,
): Promise<void> {
  const trimmed = content.trim();
  if (!trimmed) {
    return;
  }

  if (typeof tab?.id !== 'number' || classifyTabAccess(tab.url) === 'restricted') {
    await openStudioTab(trimmed);
    return;
  }

  try {
    await ensureOffscreenDocument();
    const settings = await getSettings();
    const reply = (await chrome.runtime.sendMessage({
      type: 'OFFSCREEN_RENDER_QR',
      content: trimmed,
      style: { errorCorrectionLevel: settings.defaultEcc },
      sizePx: 256,
      format: 'png',
    } satisfies RuntimeMessage)) as OffscreenRenderReply | undefined;

    await injectAndNotifyTab(tab.id, {
      type: 'SHOW_QR_MODAL',
      content: trimmed,
      label,
      pngDataUrl: reply?.ok ? reply.dataUrl : undefined,
    });
  } catch {
    await openStudioTab(trimmed);
  }
}

/**
 * Registers extension context menus idempotently on install or startup.
 */
export async function installContextMenus(): Promise<void> {
  await chrome.contextMenus.removeAll();

  const specs: Array<{
    id: string;
    parentId?: string;
    title: string;
    contexts: chrome.contextMenus.CreateProperties['contexts'];
  }> = [
    {
      id: CONTEXT_MENU_IDS.parent,
      title: getLocalizedLabel('menuParent', 'QR Studio'),
      contexts: ['image', 'link', 'selection', 'page'],
    },
    {
      id: CONTEXT_MENU_IDS.decodeImage,
      parentId: CONTEXT_MENU_IDS.parent,
      title: getLocalizedLabel('menuDecodeImage', 'Decode QR from this image'),
      contexts: ['image'],
    },
    {
      id: CONTEXT_MENU_IDS.createLink,
      parentId: CONTEXT_MENU_IDS.parent,
      title: getLocalizedLabel('menuCreateLink', 'Create QR for this link'),
      contexts: ['link'],
    },
    {
      id: CONTEXT_MENU_IDS.createSelection,
      parentId: CONTEXT_MENU_IDS.parent,
      title: `${getLocalizedLabel('menuCreateSelection', 'Create QR for selection')}: "%s"`,
      contexts: ['selection'],
    },
    {
      id: CONTEXT_MENU_IDS.createPage,
      parentId: CONTEXT_MENU_IDS.parent,
      title: getLocalizedLabel('menuCreatePage', 'Create QR for this page'),
      contexts: ['page'],
    },
    {
      id: CONTEXT_MENU_IDS.snipScreen,
      parentId: CONTEXT_MENU_IDS.parent,
      title: getLocalizedLabel('menuSnipScreen', 'Scan QR from screen region'),
      contexts: ['page', 'image', 'link', 'selection'],
    },
  ];

  for (const spec of specs) {
    chrome.contextMenus.create(spec);
  }
}

/**
 * Dispatches context-menu actions for decoding images, generating quick QRs,
 * or launching screen region snip.
 */
export async function handleContextMenuClick(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab,
): Promise<void> {
  switch (info.menuItemId) {
    case CONTEXT_MENU_IDS.decodeImage:
      await handleDecodeImageMenu(info, tab);
      return;
    case CONTEXT_MENU_IDS.createLink: {
      const url = info.linkUrl ?? '';
      await handleCreateMenu(url, buildHistoryLabel(url), tab);
      return;
    }
    case CONTEXT_MENU_IDS.createSelection: {
      const selection = info.selectionText ?? '';
      await handleCreateMenu(selection, buildHistoryLabel(selection), tab);
      return;
    }
    case CONTEXT_MENU_IDS.createPage: {
      const pageUrl = info.pageUrl ?? tab?.url ?? '';
      const label = tab?.title?.trim() || buildHistoryLabel(pageUrl);
      await handleCreateMenu(pageUrl, label, tab);
      return;
    }
    case CONTEXT_MENU_IDS.snipScreen:
      if (tab) {
        await startRegionSnipForTab(tab);
      }
      return;
    default:
      return;
  }
}

async function resolveTargetTab(tabId?: number): Promise<chrome.tabs.Tab | undefined> {
  if (typeof tabId === 'number') {
    try {
      return await chrome.tabs.get(tabId);
    } catch {
      return undefined;
    }
  }
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return activeTab;
}

/**
 * Handles runtime messages targeted at the MV3 service worker.
 */
export async function handleRuntimeMessage(
  message: RuntimeMessage,
  sender: chrome.runtime.MessageSender,
): Promise<ServiceWorkerResponse> {
  switch (message.type) {
    case 'START_REGION_SNIP': {
      const targetTab = await resolveTargetTab(message.tabId ?? sender.tab?.id);
      if (!targetTab) {
        return { ok: false, mode: 'blocked', error: 'No active tab available.' };
      }
      const snipResult = await startRegionSnipForTab(targetTab);
      return {
        ok: snipResult.mode !== 'blocked',
        mode: snipResult.mode,
        ...(snipResult.reason ? { error: snipResult.reason } : {}),
      };
    }
    case 'SNIP_COMPLETE':
      return handleSnipComplete(message.cropRect, sender);
    case 'SNIP_CANCELLED':
      return { ok: true };
    case 'OPEN_STUDIO':
      await openStudioTab(message.content);
      return { ok: true };
    default:
      return { ok: false, error: 'Unsupported message for service worker.' };
  }
}

function isServiceWorkerMessage(message: RuntimeMessage | undefined): boolean {
  if (!message) {
    return false;
  }
  return (
    message.type === 'START_REGION_SNIP' ||
    message.type === 'SNIP_COMPLETE' ||
    message.type === 'SNIP_CANCELLED' ||
    message.type === 'OPEN_STUDIO'
  );
}

/**
 * Registers top-level MV3 service worker listeners when running in Chrome.
 */
export function setupServiceWorker(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onInstalled) {
    return;
  }

  chrome.runtime.onInstalled.addListener(() => {
    void installContextMenus();
  });

  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    void handleContextMenuClick(info, tab);
  });

  chrome.commands?.onCommand.addListener((command) => {
    if (command !== 'trigger-region-snip') {
      return;
    }
    void (async () => {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTab) {
        await startRegionSnipForTab(activeTab);
      }
    })();
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
    if (!isServiceWorkerMessage(message)) {
      return false;
    }
    void (async () => {
      const response = await handleRuntimeMessage(message, sender);
      sendResponse(response);
    })();
    return true;
  });
}

setupServiceWorker();
