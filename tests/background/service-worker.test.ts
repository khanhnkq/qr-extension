import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { CropRect, DecodedQrResult, RuntimeMessage } from '../../src/core/types';
import { listHistory } from '../../src/core/storage';
import {
  CONTEXT_MENU_IDS,
  PENDING_SNIP_KEY,
  classifyTabAccess,
  ensureOffscreenDocument,
  handleContextMenuClick,
  handleRuntimeMessage,
  installContextMenus,
  setupServiceWorker,
  startRegionSnipForTab,
} from '../../src/background/service-worker';
import { handleOffscreenMessage } from '../../src/offscreen/offscreen';
import * as qrDecoder from '../../src/core/qr-decoder';
import * as qrEncoder from '../../src/core/qr-encoder';

interface MockStores {
  local: Record<string, unknown>;
  session: Record<string, unknown>;
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function installMockChrome() {
  const stores: MockStores = {
    local: {},
    session: {},
  };

  const makeStorageArea = (area: Record<string, unknown>) => ({
    get: vi.fn(async (keys?: string | string[]) => {
      if (!keys) {
        return { ...area };
      }
      const keyList = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const key of keyList) {
        if (key in area) {
          out[key] = area[key];
        }
      }
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(area, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const keyList = Array.isArray(keys) ? keys : [keys];
      for (const key of keyList) {
        delete area[key];
      }
    }),
  });

  const chromeMock = {
    runtime: {
      getURL: vi.fn((path: string) => `chrome-extension://test-ext-id/${path}`),
      getContexts: vi.fn(async () => [] as Array<{ contextType: string; documentUrl?: string }>),
      sendMessage: vi.fn(async (_msg: RuntimeMessage): Promise<unknown> => ({ ok: true })),
      onInstalled: { addListener: vi.fn() },
      onStartup: { addListener: vi.fn() },
      onMessage: { addListener: vi.fn() },
    },
    offscreen: {
      createDocument: vi.fn(async () => undefined),
      Reason: { DOM_SCRAPING: 'DOM_SCRAPING' },
    },
    storage: {
      local: makeStorageArea(stores.local),
      session: makeStorageArea(stores.session),
    },
    scripting: {
      executeScript: vi.fn(async () => []),
    },
    tabs: {
      captureVisibleTab: vi.fn(async () => 'data:image/png;base64,MOCKSCREENSHOT'),
      create: vi.fn(async (opts: { url: string }) => ({ id: 99, url: opts.url })),
      query: vi.fn(async () => [{ id: 1, windowId: 10, url: 'https://example.com' }]),
      get: vi.fn(async (tabId: number) => ({ id: tabId, windowId: 10, url: 'https://example.com' })),
      sendMessage: vi.fn(async () => undefined),
    },
    contextMenus: {
      removeAll: vi.fn(async () => undefined),
      create: vi.fn(),
      onClicked: { addListener: vi.fn() },
    },
    commands: {
      onCommand: { addListener: vi.fn() },
    },
    i18n: {
      getMessage: vi.fn(() => ''),
    },
  };

  (globalThis as { chrome?: unknown }).chrome = chromeMock;
  return { chromeMock, stores };
}

describe('service-worker', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    installMockChrome();
  });

  test('classifyTabAccess categorizes scriptable, pdf-or-embed, and restricted URLs', () => {
    expect(classifyTabAccess('https://example.com/path?a=1')).toBe('scriptable');
    expect(classifyTabAccess('http://localhost:3000/page')).toBe('scriptable');

    expect(classifyTabAccess('https://example.com/manual.pdf')).toBe('pdf-or-embed');
    expect(classifyTabAccess('https://example.com/Report.PDF?download=1#page=2')).toBe(
      'pdf-or-embed',
    );
    expect(classifyTabAccess('file:///Users/demo/document.pdf')).toBe('pdf-or-embed');

    expect(classifyTabAccess('chrome://settings')).toBe('restricted');
    expect(classifyTabAccess('chrome-extension://abcdef/popup.html')).toBe('restricted');
    expect(classifyTabAccess('edge://settings')).toBe('restricted');
    expect(classifyTabAccess('about:blank')).toBe('restricted');
    expect(classifyTabAccess('https://chromewebstore.google.com/detail/xyz')).toBe('restricted');
    expect(classifyTabAccess('https://chrome.google.com/webstore/detail/xyz')).toBe('restricted');
    expect(classifyTabAccess(undefined)).toBe('restricted');
    expect(classifyTabAccess('')).toBe('restricted');
  });

  test('serializes concurrent ensureOffscreenDocument calls to a single createDocument call', async () => {
    const { chromeMock } = installMockChrome();
    const createGate = createDeferred<void>();
    let hasCreated = false;

    chromeMock.runtime.getContexts.mockImplementation(async () =>
      hasCreated
        ? [
            {
              contextType: 'OFFSCREEN_DOCUMENT',
              documentUrl: 'chrome-extension://test-ext-id/src/offscreen/offscreen.html',
            },
          ]
        : [],
    );
    chromeMock.offscreen.createDocument.mockImplementation(async () => {
      await createGate.promise;
      hasCreated = true;
    });

    const p1 = ensureOffscreenDocument();
    const p2 = ensureOffscreenDocument();
    const p3 = ensureOffscreenDocument();

    createGate.resolve();
    await Promise.all([p1, p2, p3]);

    expect(chromeMock.offscreen.createDocument).toHaveBeenCalledTimes(1);
    expect(chromeMock.offscreen.createDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'src/offscreen/offscreen.html',
      }),
    );

    await ensureOffscreenDocument();
    expect(chromeMock.offscreen.createDocument).toHaveBeenCalledTimes(1);
  });

  test('routes to snip.html via captureVisibleTab on PDF tab or when executeScript fails', async () => {
    const { chromeMock, stores } = installMockChrome();
    chromeMock.tabs.captureVisibleTab.mockResolvedValueOnce('data:image/png;base64,PDFSHOT');

    const pdfTab = {
      id: 42,
      windowId: 7,
      url: 'https://example.com/whitepaper.pdf',
    } as chrome.tabs.Tab;

    const pdfResult = await startRegionSnipForTab(pdfTab);

    expect(pdfResult.mode).toBe('snip-tab');
    expect(chromeMock.tabs.captureVisibleTab).toHaveBeenCalledTimes(1);
    expect(stores.session.pendingSnipScreenshot).toEqual(
      expect.objectContaining({
        dataUrl: 'data:image/png;base64,PDFSHOT',
        tabId: 42,
      }),
    );
    expect(stores.session.captureBusy).toBeUndefined();
    expect(chromeMock.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test-ext-id/src/snip/snip.html',
    });

    chromeMock.scripting.executeScript.mockRejectedValueOnce(new Error('Embed blocked'));
    chromeMock.tabs.captureVisibleTab.mockResolvedValueOnce('data:image/png;base64,EMBEDSHOT');

    const embedTab = {
      id: 43,
      windowId: 7,
      url: 'https://example.com/viewer?doc=1',
    } as chrome.tabs.Tab;

    const embedResult = await startRegionSnipForTab(embedTab);
    expect(embedResult.mode).toBe('snip-tab');
    expect(chromeMock.scripting.executeScript).toHaveBeenCalledTimes(1);
    expect(chromeMock.tabs.captureVisibleTab).toHaveBeenCalledTimes(2);
  });

  test('returns blocked mode cleanly on chrome:// when both executeScript and captureVisibleTab fail', async () => {
    const { chromeMock, stores } = installMockChrome();
    chromeMock.scripting.executeScript.mockRejectedValueOnce(
      new Error('Cannot access a chrome:// URL'),
    );
    chromeMock.tabs.captureVisibleTab.mockRejectedValueOnce(
      new Error('Cannot capture a chrome:// URL'),
    );

    const tab = {
      id: 11,
      windowId: 1,
      url: 'chrome://extensions',
    } as chrome.tabs.Tab;

    const result = await startRegionSnipForTab(tab);

    expect(result.mode).toBe('blocked');
    expect(chromeMock.tabs.create).not.toHaveBeenCalled();
    expect(stores.session.captureBusy).toBeFalsy();
  });

  test('SNIP_COMPLETE serializes concurrent captures and cleans up captureBusy on error', async () => {
    const { chromeMock, stores } = installMockChrome();

    let activeCaptures = 0;
    let maxConcurrentCaptures = 0;
    const firstCaptureStarted = createDeferred<void>();
    const firstCaptureGate = createDeferred<string>();
    let captureAttempt = 0;

    chromeMock.tabs.captureVisibleTab.mockImplementation(async () => {
      activeCaptures += 1;
      maxConcurrentCaptures = Math.max(maxConcurrentCaptures, activeCaptures);
      captureAttempt += 1;
      try {
        if (captureAttempt === 1) {
          firstCaptureStarted.resolve();
          return await firstCaptureGate.promise;
        }
        return 'data:image/png;base64,SECOND';
      } finally {
        activeCaptures -= 1;
      }
    });

    chromeMock.runtime.sendMessage.mockImplementation(async (msg: RuntimeMessage) => {
      if (msg.type === 'OFFSCREEN_DECODE') {
        return {
          ok: true,
          results: [
            {
              text: 'https://qr.example/snip',
              format: 'qr_code',
              source: 'snip',
              isSafeUrl: true,
            },
          ] satisfies DecodedQrResult[],
        };
      }
      return { ok: true };
    });

    const cropRect: CropRect = { x: 10, y: 20, width: 120, height: 120, devicePixelRatio: 2 };
    const sender = {
      tab: { id: 5, windowId: 2, url: 'https://example.com' },
    } as chrome.runtime.MessageSender;

    const call1 = handleRuntimeMessage({ type: 'SNIP_COMPLETE', cropRect }, sender);
    const call2 = handleRuntimeMessage({ type: 'SNIP_COMPLETE', cropRect }, sender);

    await firstCaptureStarted.promise;
    expect(stores.session.captureBusy).toEqual({
      busy: true,
      acquiredAt: expect.any(Number),
    });
    expect(chromeMock.tabs.captureVisibleTab).toHaveBeenCalledTimes(1);

    firstCaptureGate.reject(new Error('Tab closed mid-capture'));

    const [res1, res2] = await Promise.all([call1, call2]);

    expect(maxConcurrentCaptures).toBe(1);
    expect(res1).toEqual(expect.objectContaining({ ok: false }));
    expect(res2).toEqual(expect.objectContaining({ ok: true }));
    expect(stores.session.captureBusy).toBeUndefined();
    expect(chromeMock.tabs.captureVisibleTab).toHaveBeenCalledTimes(2);
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(
      5,
      expect.objectContaining({
        type: 'SHOW_DECODE_TOAST',
        results: [expect.objectContaining({ text: 'https://qr.example/snip', isSafeUrl: true })],
      }),
    );
  });

  test('context menu decode saves history and injects toast with isSafeUrl preserved', async () => {
    const { chromeMock } = installMockChrome();

    const unsafeResult: DecodedQrResult = {
      text: 'javascript:alert(1)',
      format: 'qr_code',
      source: 'context-menu',
      isSafeUrl: false,
    };

    chromeMock.runtime.sendMessage.mockImplementation(async (msg: RuntimeMessage) => {
      if (msg.type === 'OFFSCREEN_DECODE') {
        return { ok: true, results: [unsafeResult] };
      }
      return { ok: true };
    });

    await handleContextMenuClick(
      {
        menuItemId: CONTEXT_MENU_IDS.decodeImage,
        srcUrl: 'https://cdn.example.com/qr.png',
        editable: false,
        pageUrl: 'https://example.com/article',
      },
      { id: 77, windowId: 3, url: 'https://example.com/article' } as chrome.tabs.Tab,
    );

    expect(chromeMock.offscreen.createDocument).toHaveBeenCalledTimes(1);
    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'OFFSCREEN_DECODE',
      imageUrl: 'https://cdn.example.com/qr.png',
      source: 'context-menu',
    });

    const saved = await listHistory();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toEqual(
      expect.objectContaining({
        kind: 'scanned',
        content: 'javascript:alert(1)',
      }),
    );

    expect(chromeMock.scripting.executeScript).toHaveBeenCalledWith({
      target: { tabId: 77 },
      files: ['content/result-widget.js'],
    });
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(77, {
      type: 'SHOW_DECODE_TOAST',
      results: [expect.objectContaining({ text: 'javascript:alert(1)', isSafeUrl: false })],
    });
  });

  test('context menu decode shows error toast without saving history when decode fails', async () => {
    const { chromeMock } = installMockChrome();

    chromeMock.runtime.sendMessage.mockImplementation(async (msg: RuntimeMessage) => {
      if (msg.type === 'OFFSCREEN_DECODE') {
        return { ok: false, error: 'Failed to fetch image: 403' };
      }
      return { ok: true };
    });

    await handleContextMenuClick(
      {
        menuItemId: CONTEXT_MENU_IDS.decodeImage,
        srcUrl: 'https://blocked.example.com/qr.png',
        editable: false,
        pageUrl: 'https://example.com/article',
      },
      { id: 78, windowId: 3, url: 'https://example.com/article' } as chrome.tabs.Tab,
    );

    expect(await listHistory()).toHaveLength(0);
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(78, {
      type: 'SHOW_DECODE_TOAST',
      results: [],
      error: 'Failed to fetch image: 403',
    });
  });

  test('context menu decode replaces raw Failed to fetch CORS error with friendly guidance', async () => {
    const { chromeMock } = installMockChrome();

    chromeMock.runtime.sendMessage.mockImplementation(async (msg: RuntimeMessage) => {
      if (msg.type === 'OFFSCREEN_DECODE') {
        return { ok: false, error: 'Failed to fetch' };
      }
      return { ok: true };
    });

    await handleContextMenuClick(
      {
        menuItemId: CONTEXT_MENU_IDS.decodeImage,
        srcUrl: 'https://cors-blocked.example.com/qr.png',
        editable: false,
        pageUrl: 'https://example.com/article',
      },
      { id: 79, windowId: 3, url: 'https://example.com/article' } as chrome.tabs.Tab,
    );

    expect(await listHistory()).toHaveLength(0);
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(79, {
      type: 'SHOW_DECODE_TOAST',
      results: [],
      error: 'Image blocked by site CORS policy. Use Scan screen region instead.',
    });
  });

  test('context menu create actions render PNG via offscreen and send SHOW_QR_MODAL', async () => {
    const { chromeMock } = installMockChrome();

    chromeMock.runtime.sendMessage.mockImplementation(async (msg: RuntimeMessage) => {
      if (msg.type === 'OFFSCREEN_RENDER_QR') {
        return { ok: true, dataUrl: 'data:image/png;base64,RENDEREDQR' };
      }
      return { ok: true };
    });

    await handleContextMenuClick(
      {
        menuItemId: CONTEXT_MENU_IDS.createLink,
        linkUrl: 'https://docs.example.com/guide',
        editable: false,
        pageUrl: 'https://example.com',
      },
      { id: 88, windowId: 3, url: 'https://example.com' } as chrome.tabs.Tab,
    );

    expect(chromeMock.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'OFFSCREEN_RENDER_QR',
        content: 'https://docs.example.com/guide',
        format: 'png',
      }),
    );
    expect(chromeMock.scripting.executeScript).toHaveBeenCalledWith({
      target: { tabId: 88 },
      files: ['content/result-widget.js'],
    });
    expect(chromeMock.tabs.sendMessage).toHaveBeenCalledWith(88, {
      type: 'SHOW_QR_MODAL',
      content: 'https://docs.example.com/guide',
      label: 'https://docs.example.com/guide',
      pngDataUrl: 'data:image/png;base64,RENDEREDQR',
    });
  });

  test('installContextMenus clears previous menus and registers parent + 5 child items', async () => {
    const { chromeMock } = installMockChrome();

    await installContextMenus();

    expect(chromeMock.contextMenus.removeAll).toHaveBeenCalledTimes(1);
    const createdIds = chromeMock.contextMenus.create.mock.calls.map(
      (args) => (args[0] as { id: string }).id,
    );
    expect(createdIds).toEqual([
      'qr-parent',
      'qr-decode-image',
      'qr-create-link',
      'qr-create-selection',
      'qr-create-page',
      'qr-snip-screen',
    ]);
  });

  test('OPEN_STUDIO stores optional draft content in session storage and opens studio.html', async () => {
    const { chromeMock, stores } = installMockChrome();

    const response = await handleRuntimeMessage(
      { type: 'OPEN_STUDIO', content: 'https://studio.example.com' },
      {} as chrome.runtime.MessageSender,
    );

    expect(response).toEqual({ ok: true });
    expect(stores.session.studioDraftContent).toBe('https://studio.example.com');
    expect(chromeMock.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://test-ext-id/src/studio/studio.html',
    });
  });

  test('startRegionSnipForTab cleans up PENDING_SNIP_KEY if tabs.create fails', async () => {
    const { chromeMock, stores } = installMockChrome();
    chromeMock.tabs.captureVisibleTab.mockResolvedValueOnce('data:image/png;base64,PDFSHOT');
    chromeMock.tabs.create.mockRejectedValueOnce(new Error('Tab creation denied'));

    const pdfTab = {
      id: 44,
      windowId: 7,
      url: 'https://example.com/manual.pdf',
    } as chrome.tabs.Tab;

    const result = await startRegionSnipForTab(pdfTab);

    expect(result).toEqual({
      mode: 'blocked',
      reason: 'Tab creation denied',
    });
    expect(stores.session[PENDING_SNIP_KEY]).toBeUndefined();
    expect(chromeMock.storage.session.remove).toHaveBeenCalledWith(PENDING_SNIP_KEY);
  });

  test('SNIP_CANCELLED removes PENDING_SNIP_KEY from session storage', async () => {
    const { chromeMock, stores } = installMockChrome();
    stores.session[PENDING_SNIP_KEY] = {
      dataUrl: 'data:image/png;base64,STALE',
      tabId: 42,
      pageUrl: 'https://example.com/manual.pdf',
      createdAt: Date.now(),
    };

    const response = await handleRuntimeMessage(
      { type: 'SNIP_CANCELLED' },
      {} as chrome.runtime.MessageSender,
    );

    expect(response).toEqual({ ok: true });
    expect(stores.session[PENDING_SNIP_KEY]).toBeUndefined();
    expect(chromeMock.storage.session.remove).toHaveBeenCalledWith(PENDING_SNIP_KEY);
  });

  test('recovers from stale captureBusy lock (>15s) and clears stale lock on runtime.onStartup', async () => {
    const { chromeMock, stores } = installMockChrome();
    stores.session.captureBusy = {
      busy: true,
      acquiredAt: Date.now() - 20_000,
    };

    setupServiceWorker();
    expect(chromeMock.runtime.onStartup.addListener).toHaveBeenCalledTimes(1);
    const onStartupCb = chromeMock.runtime.onStartup.addListener.mock.calls[0][0] as () => void;
    onStartupCb();
    await vi.waitFor(() => {
      expect(stores.session.captureBusy).toBeUndefined();
    });

    // Also verify withCaptureLock recovers directly if a stale lock is present mid-session
    stores.session.captureBusy = {
      busy: true,
      acquiredAt: Date.now() - 20_000,
    };
    chromeMock.runtime.sendMessage.mockResolvedValueOnce({ ok: true, results: [] });

    const cropRect: CropRect = { x: 0, y: 0, width: 50, height: 50, devicePixelRatio: 1 };
    const sender = {
      tab: { id: 9, windowId: 2, url: 'https://example.com' },
    } as chrome.runtime.MessageSender;

    const response = await handleRuntimeMessage({ type: 'SNIP_COMPLETE', cropRect }, sender);
    expect(response).toEqual({ ok: true, results: [] });
    expect(chromeMock.tabs.captureVisibleTab).toHaveBeenCalledTimes(1);
    expect(stores.session.captureBusy).toBeUndefined();

    // Fresh lock (<15s) is still respected and rejects concurrent capture
    stores.session.captureBusy = {
      busy: true,
      acquiredAt: Date.now() - 1_000,
    };
    const blockedResp = await handleRuntimeMessage({ type: 'SNIP_COMPLETE', cropRect }, sender);
    expect(blockedResp).toEqual({
      ok: false,
      error: 'Screen capture already in progress.',
    });
    expect(chromeMock.tabs.captureVisibleTab).toHaveBeenCalledTimes(1);
  });

  test('context menu decode catches toast injection errors on closed tabs without rejecting', async () => {
    const { chromeMock } = installMockChrome();
    chromeMock.runtime.sendMessage.mockResolvedValueOnce({
      ok: true,
      results: [
        {
          text: 'https://example.com/ok',
          format: 'qr_code',
          source: 'context-menu',
          isSafeUrl: true,
        },
      ] satisfies DecodedQrResult[],
    });
    chromeMock.scripting.executeScript.mockRejectedValueOnce(new Error('No tab with id: 79'));

    await expect(
      handleContextMenuClick(
        {
          menuItemId: CONTEXT_MENU_IDS.decodeImage,
          srcUrl: 'https://cdn.example.com/qr.png',
          editable: false,
          pageUrl: 'https://example.com/article',
        },
        { id: 79, windowId: 3, url: 'https://example.com/article' } as chrome.tabs.Tab,
      ),
    ).resolves.toBeUndefined();

    const saved = await listHistory();
    expect(saved).toHaveLength(1);
  });

  test('setupServiceWorker onMessage catches unexpected errors and always calls sendResponse', async () => {
    const { chromeMock } = installMockChrome();
    chromeMock.tabs.create.mockRejectedValueOnce(new Error('Window closed'));

    setupServiceWorker();
    expect(chromeMock.runtime.onMessage.addListener).toHaveBeenCalledTimes(1);
    const listener = chromeMock.runtime.onMessage.addListener.mock.calls[0][0] as (
      msg: RuntimeMessage,
      sender: chrome.runtime.MessageSender,
      sendResponse: (resp: unknown) => void,
    ) => boolean;

    const sendResponse = vi.fn();
    const keepChannelOpen = listener(
      { type: 'OPEN_STUDIO', content: 'https://example.com' },
      {} as chrome.runtime.MessageSender,
      sendResponse,
    );

    expect(keepChannelOpen).toBe(true);
    await vi.waitFor(() => {
      expect(sendResponse).toHaveBeenCalledWith({
        ok: false,
        error: 'Window closed',
      });
    });
  });
});

describe('offscreen handler', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('handles OFFSCREEN_DECODE and OFFSCREEN_RENDER_QR cleanly', async () => {
    const decoded: DecodedQrResult[] = [
      {
        text: 'https://offscreen.example',
        format: 'qr_code',
        source: 'context-menu',
        isSafeUrl: true,
      },
    ];
    const decodeSpy = vi.spyOn(qrDecoder, 'decodeBlobOrDataUrl').mockResolvedValueOnce(decoded);
    const renderSpy = vi
      .spyOn(qrEncoder, 'renderQrBlob')
      .mockResolvedValueOnce(new Blob(['PNGDATA'], { type: 'image/png' }));

    const decodeResp = await handleOffscreenMessage({
      type: 'OFFSCREEN_DECODE',
      imageUrl: 'https://offscreen.example/qr.png',
      source: 'context-menu',
    });
    expect(decodeSpy).toHaveBeenCalledWith(
      'https://offscreen.example/qr.png',
      'context-menu',
      undefined,
    );
    expect(decodeResp).toEqual({ ok: true, results: decoded });

    const renderResp = await handleOffscreenMessage({
      type: 'OFFSCREEN_RENDER_QR',
      content: 'https://offscreen.example',
      format: 'png',
      sizePx: 256,
    });
    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(renderResp).toEqual(
      expect.objectContaining({
        ok: true,
        dataUrl: expect.stringMatching(/^data:image\/png;base64,/),
      }),
    );
  });
});
