import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RuntimeMessage } from '../../src/core/types';

const WIDGET_HOST_ID = 'qr-studio-widget-root';
const WIDGET_FLAG = '__qrStudioResultWidgetRegistered';

describe('result-widget', () => {
  let addListenerMock: ReturnType<typeof vi.fn>;
  let sendMessageMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    delete (globalThis as Record<string, unknown>)[WIDGET_FLAG];
    document.documentElement.querySelectorAll(`#${WIDGET_HOST_ID}`).forEach((el) => el.remove());

    addListenerMock = vi.fn();
    sendMessageMock = vi.fn(async () => ({ ok: true }));

    (globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        onMessage: { addListener: addListenerMock },
        sendMessage: sendMessageMock,
      },
      storage: {
        local: {
          get: vi.fn(async () => ({})),
        },
      },
      i18n: {
        getUILanguage: () => 'en',
      },
    };
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[WIDGET_FLAG];
    document.documentElement.querySelectorAll(`#${WIDGET_HOST_ID}`).forEach((el) => el.remove());
    vi.restoreAllMocks();
  });

  test('guards listener registration against duplicate injections', async () => {
    const mod = await import('../../src/content/result-widget');
    mod.closeResultWidget();
    delete (globalThis as Record<string, unknown>)[WIDGET_FLAG];
    addListenerMock.mockClear();

    mod.registerResultWidget();
    mod.registerResultWidget();

    expect(addListenerMock).toHaveBeenCalledTimes(1);
  });

  test('renders SHOW_DECODE_TOAST with Open link ONLY for safe HTTP/HTTPS URLs', async () => {
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const writeTextMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const mod = await import('../../src/content/result-widget');
    await mod.renderResultWidgetMessage({
      type: 'SHOW_DECODE_TOAST',
      results: [
        {
          text: 'https://example.com/safe',
          format: 'qr_code',
          source: 'snip',
          isSafeUrl: true,
        },
        {
          text: 'javascript:alert(1)',
          format: 'qr_code',
          source: 'snip',
          isSafeUrl: false,
        },
      ],
    });

    const host = document.getElementById(WIDGET_HOST_ID);
    expect(host).not.toBeNull();
    expect(host?.shadowRoot).toBeNull();

    const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
    const links = Array.from(shadow.querySelectorAll('a'));
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://example.com/safe');

    const copyButtons = Array.from(shadow.querySelectorAll('button[data-action="copy-text"]'));
    expect(copyButtons).toHaveLength(2);
    (copyButtons[0] as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith('https://example.com/safe');
      expect(copyButtons[0].textContent).toBe('Copied');
    });

    const closeBtn = shadow.querySelector('button[data-action="close"]') as HTMLButtonElement;
    closeBtn.click();
    expect(document.getElementById(WIDGET_HOST_ID)).toBeNull();
  });

  test('renders SHOW_DECODE_TOAST error state when no QR is found', async () => {
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const mod = await import('../../src/content/result-widget');

    await mod.renderResultWidgetMessage({
      type: 'SHOW_DECODE_TOAST',
      results: [],
      error: 'No valid QR code found in selected region.',
    });

    const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
    expect(shadow.textContent).toContain('No valid QR code found in selected region.');
    expect(shadow.querySelectorAll('a')).toHaveLength(0);
  });

  test('renders SHOW_QR_MODAL with CSP-safe inline preview (no <img src="data:...">) and Open Studio dispatch', async () => {
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const mod = await import('../../src/content/result-widget');
    mod.closeResultWidget();

    const msg: RuntimeMessage = {
      type: 'SHOW_QR_MODAL',
      content: 'https://qr.example/page',
      label: 'Example Page',
      pngDataUrl: 'data:image/png;base64,QUJDRA==',
    };
    await mod.renderResultWidgetMessage(msg);

    const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
    expect(shadow.querySelector('img')).toBeNull();
    const inlinePreview = shadow.querySelector('.preview-frame svg, .preview-frame canvas');
    expect(inlinePreview).not.toBeNull();
    expect(shadow.textContent).toContain('https://qr.example/page');

    const copyPngBtn = shadow.querySelector('button[data-action="copy-png"]') as HTMLButtonElement;
    const downloadBtn = shadow.querySelector('button[data-action="download-png"]') as HTMLButtonElement;
    expect(copyPngBtn.disabled).toBe(false);
    expect(downloadBtn.disabled).toBe(false);

    const studioBtn = shadow.querySelector('button[data-action="open-studio"]') as HTMLButtonElement;
    studioBtn.click();
    expect(sendMessageMock).toHaveBeenCalledWith({
      type: 'OPEN_STUDIO',
      content: 'https://qr.example/page',
    });
    expect(document.getElementById(WIDGET_HOST_ID)).toBeNull();
  });

  test('renders SHOW_QR_MODAL without pngDataUrl with inline preview and enabled Copy/Download PNG fallback', async () => {
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const mod = await import('../../src/content/result-widget');
    mod.closeResultWidget();

    const clipboardWriteMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { write: clipboardWriteMock },
      configurable: true,
    });
    const OriginalClipboardItem = (globalThis as { ClipboardItem?: unknown }).ClipboardItem;
    class MockClipboardItem {
      public readonly items: Record<string, Blob>;
      constructor(items: Record<string, Blob>) {
        this.items = items;
      }
    }
    (globalThis as { ClipboardItem?: unknown }).ClipboardItem = MockClipboardItem;

    const fillRectMock = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '#FFFFFF',
      fillRect: fillRectMock,
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb) {
      cb(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
    });

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:qr-fallback-png');
    URL.revokeObjectURL = vi.fn();
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    try {
      await mod.renderResultWidgetMessage({
        type: 'SHOW_QR_MODAL',
        content: 'https://qr.example/fallback',
        label: 'Fallback QR',
      });

      const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
      expect(shadow.querySelector('img')).toBeNull();
      const previewEl = shadow.querySelector('.preview-frame svg, .preview-frame canvas');
      expect(previewEl).not.toBeNull();

      const copyPngBtn = shadow.querySelector('button[data-action="copy-png"]') as HTMLButtonElement;
      const downloadBtn = shadow.querySelector(
        'button[data-action="download-png"]',
      ) as HTMLButtonElement;
      expect(copyPngBtn.disabled).toBe(false);
      expect(downloadBtn.disabled).toBe(false);

      copyPngBtn.click();
      await vi.waitFor(() => {
        expect(clipboardWriteMock).toHaveBeenCalledTimes(1);
        expect(copyPngBtn.textContent).toBe('Copied');
      });
      expect(fillRectMock).toHaveBeenCalled();

      downloadBtn.click();
      await vi.waitFor(() => {
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      });
    } finally {
      (globalThis as { ClipboardItem?: unknown }).ClipboardItem = OriginalClipboardItem;
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
    }
  });

  test('works under strict Trusted Types with zero .innerHTML usage across src/content/', async () => {
    const fsSpec = 'node:fs';
    const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
      readdirSync(dir: string): string[];
      readFileSync(file: string, encoding: string): string;
    };
    const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
    const contentDir = `${cwd}/src/content`;
    const files = fsMod.readdirSync(contentDir).filter((f: string) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const source = fsMod.readFileSync(`${contentDir}/${file}`, 'utf8');
      expect(source, `${file} must not use .innerHTML`).not.toContain('.innerHTML');
    }

    const elemInnerHtmlDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(Element.prototype, 'innerHTML', {
      configurable: true,
      get() {
        return elemInnerHtmlDesc?.get ? elemInnerHtmlDesc.get.call(this) : '';
      },
      set() {
        throw new TypeError("This document requires 'TrustedHTML' assignment.");
      },
    });

    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const mod = await import('../../src/content/result-widget');
    mod.closeResultWidget();

    try {
      await mod.renderResultWidgetMessage({
        type: 'SHOW_DECODE_TOAST',
        results: [
          {
            text: 'https://trusted.example',
            format: 'qr_code',
            source: 'dom',
            isSafeUrl: true,
          },
        ],
      });

      const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
      expect(shadow.querySelector('.title-icon svg')).not.toBeNull();
      expect(shadow.querySelector('button[data-action="close-icon"] svg')).not.toBeNull();

      await mod.renderResultWidgetMessage({
        type: 'SHOW_QR_MODAL',
        content: 'https://trusted.example/modal',
      });
      expect(shadow.querySelector('.preview-frame svg')).not.toBeNull();
    } finally {
      if (elemInnerHtmlDesc) {
        Object.defineProperty(Element.prototype, 'innerHTML', elemInnerHtmlDesc);
      }
      mod.closeResultWidget();
    }
  });

  test('sets defensive !important inline styles on #qr-studio-widget-root and pointer-events: auto inside shadow', async () => {
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const mod = await import('../../src/content/result-widget');
    mod.closeResultWidget();

    await mod.renderResultWidgetMessage({
      type: 'SHOW_DECODE_TOAST',
      results: [],
    });

    const host = document.getElementById(WIDGET_HOST_ID) as HTMLElement;
    expect(host).not.toBeNull();
    expect(host.style.position).toBe('fixed');
    expect(host.style.getPropertyPriority('position')).toBe('important');
    expect(host.style.zIndex).toBe('2147483647');
    expect(host.style.getPropertyPriority('z-index')).toBe('important');
    expect(host.style.bottom).toBe('0px');
    expect(host.style.getPropertyPriority('bottom')).toBe('important');
    expect(host.style.right).toBe('0px');
    expect(host.style.getPropertyPriority('right')).toBe('important');
    expect(host.style.width).toBe('0px');
    expect(host.style.getPropertyPriority('width')).toBe('important');
    expect(host.style.height).toBe('0px');
    expect(host.style.getPropertyPriority('height')).toBe('important');
    expect(host.style.overflow).toBe('visible');
    expect(host.style.getPropertyPriority('overflow')).toBe('important');
    expect(host.style.pointerEvents).toBe('none');
    expect(host.style.getPropertyPriority('pointer-events')).toBe('important');
    expect(host.style.getPropertyPriority('display')).toBe('important');

    const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
    const styleEl = shadow.querySelector('style');
    expect(styleEl?.textContent).toMatch(/\.wrap\s*\{[^}]*pointer-events:\s*auto/);
  });
});
