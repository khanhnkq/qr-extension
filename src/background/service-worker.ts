import { getSettings } from '../core/storage';
import type { CropRect, DecodedQrResult, RuntimeMessage } from '../core/types';
import {
  CAPTURE_BUSY_KEY,
  CAPTURE_LOCK_TTL_MS,
  OFFSCREEN_DOCUMENT_PATH,
  PENDING_SNIP_KEY,
  RESULT_WIDGET_SCRIPT,
  SNIP_OVERLAY_SCRIPT,
  SNIP_PAGE_PATH,
  STUDIO_DRAFT_KEY,
  STUDIO_PAGE_PATH,
  buildHistoryLabel,
  captureTabScreenshot,
  classifyTabAccess,
  clearStaleCaptureLock,
  decodeViaOffscreenAndNotify,
  ensureOffscreenDocument,
  injectAndNotifyTab,
  openStudioTab,
  startRegionSnipForTab,
} from './capture-offscreen';
import type { CaptureLockState, SnipStartResult, TabAccessKind } from './capture-offscreen';

export {
  CAPTURE_BUSY_KEY,
  CAPTURE_LOCK_TTL_MS,
  OFFSCREEN_DOCUMENT_PATH,
  PENDING_SNIP_KEY,
  RESULT_WIDGET_SCRIPT,
  SNIP_OVERLAY_SCRIPT,
  SNIP_PAGE_PATH,
  STUDIO_DRAFT_KEY,
  STUDIO_PAGE_PATH,
  classifyTabAccess,
  clearStaleCaptureLock,
  ensureOffscreenDocument,
  startRegionSnipForTab,
};
export type { CaptureLockState, SnipStartResult, TabAccessKind };

export const CONTEXT_MENU_IDS = {
  parent: 'qr-parent',
  decodeImage: 'qr-decode-image',
  createLink: 'qr-create-link',
  createSelection: 'qr-create-selection',
  createPage: 'qr-create-page',
  snipScreen: 'qr-snip-screen',
} as const;

export interface ServiceWorkerResponse {
  ok: boolean;
  error?: string;
  mode?: SnipStartResult['mode'];
  results?: DecodedQrResult[];
}

interface OffscreenRenderReply {
  ok?: boolean;
  dataUrl?: string;
  error?: string;
}

function getLocalizedLabel(key: string, fallback: string): string {
  try {
    const localized = chrome.i18n?.getMessage(key);
    return localized && localized.trim().length > 0 ? localized : fallback;
  } catch {
    return fallback;
  }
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
      try {
        await injectAndNotifyTab(tab.id, {
          type: 'SHOW_DECODE_TOAST',
          results: [],
          error: 'No image URL available to decode.',
        });
      } catch {
        // Tab may be closed or restricted.
      }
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
      await chrome.storage.session.remove(PENDING_SNIP_KEY);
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
    void installContextMenus().catch(() => undefined);
  });

  chrome.runtime.onStartup?.addListener(() => {
    void clearStaleCaptureLock().catch(() => undefined);
  });

  chrome.contextMenus?.onClicked.addListener((info, tab) => {
    void handleContextMenuClick(info, tab).catch(() => undefined);
  });

  chrome.commands?.onCommand.addListener((command) => {
    if (command !== 'trigger-region-snip') {
      return;
    }
    void (async () => {
      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab) {
          await startRegionSnipForTab(activeTab);
        }
      } catch {
        // Ignore command failures when no active window or tab is available.
      }
    })();
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
    if (!isServiceWorkerMessage(message)) {
      return false;
    }
    void (async () => {
      try {
        const response = await handleRuntimeMessage(message, sender);
        sendResponse(response);
      } catch (error) {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : 'Unexpected service worker error.',
        });
      }
    })();
    return true;
  });
}

setupServiceWorker();
