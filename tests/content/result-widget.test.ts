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

  test('renders SHOW_QR_MODAL with pre-rendered PNG and Open Studio dispatch', async () => {
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const mod = await import('../../src/content/result-widget');

    const msg: RuntimeMessage = {
      type: 'SHOW_QR_MODAL',
      content: 'https://qr.example/page',
      label: 'Example Page',
      pngDataUrl: 'data:image/png;base64,MOCKPNG',
    };
    await mod.renderResultWidgetMessage(msg);

    const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
    const img = shadow.querySelector('img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe('data:image/png;base64,MOCKPNG');
    expect(shadow.textContent).toContain('https://qr.example/page');
    expect(shadow.querySelector('button[data-action="copy-png"]')).not.toBeNull();
    expect(shadow.querySelector('button[data-action="download-png"]')).not.toBeNull();

    const studioBtn = shadow.querySelector('button[data-action="open-studio"]') as HTMLButtonElement;
    studioBtn.click();
    expect(sendMessageMock).toHaveBeenCalledWith({
      type: 'OPEN_STUDIO',
      content: 'https://qr.example/page',
    });
    expect(document.getElementById(WIDGET_HOST_ID)).toBeNull();
  });
});
