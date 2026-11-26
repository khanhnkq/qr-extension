import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const SNIP_HOST_ID = 'qr-studio-snip-root';

describe('snip-overlay', () => {
  let sendMessageMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    document.documentElement.querySelectorAll(`#${SNIP_HOST_ID}`).forEach((el) => el.remove());
    sendMessageMock = vi.fn(async () => ({ ok: true }));
    (globalThis as { chrome?: unknown }).chrome = {
      runtime: {
        sendMessage: sendMessageMock,
      },
      i18n: {
        getUILanguage: () => 'en',
      },
    };
  });

  afterEach(() => {
    document.documentElement.querySelectorAll(`#${SNIP_HOST_ID}`).forEach((el) => el.remove());
    vi.restoreAllMocks();
  });

  test('guards against double mount and uses closed Shadow DOM', async () => {
    const mod = await import('../../src/content/snip-overlay');
    // Remove any auto-mounted host from initial import before explicit checks
    document.documentElement.querySelectorAll(`#${SNIP_HOST_ID}`).forEach((el) => el.remove());

    const first = mod.mountSnipOverlay(document);
    const second = mod.mountSnipOverlay(document);

    expect(first).toBe(true);
    expect(second).toBe(false);
    const hosts = document.querySelectorAll(`#${SNIP_HOST_ID}`);
    expect(hosts).toHaveLength(1);
    expect(hosts[0].shadowRoot).toBeNull();
  });

  test('cancels on Escape and removes overlay immediately', async () => {
    const mod = await import('../../src/content/snip-overlay');
    document.documentElement.querySelectorAll(`#${SNIP_HOST_ID}`).forEach((el) => el.remove());
    mod.mountSnipOverlay(document);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(document.getElementById(SNIP_HOST_ID)).toBeNull();
    expect(sendMessageMock).toHaveBeenCalledWith({ type: 'SNIP_CANCELLED' });
  });

  test('ignores tiny < 8px drag and sends SNIP_CANCELLED', async () => {
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');
    const mod = await import('../../src/content/snip-overlay');
    document.documentElement.querySelectorAll(`#${SNIP_HOST_ID}`).forEach((el) => el.remove());
    mod.mountSnipOverlay(document);

    const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
    const scrim = shadow.querySelector('[data-role="scrim"]') as HTMLElement;

    scrim.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 50, clientY: 50, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 55, clientY: 54, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: 55, clientY: 54, bubbles: true }));

    expect(document.getElementById(SNIP_HOST_ID)).toBeNull();
    expect(sendMessageMock).toHaveBeenCalledWith({ type: 'SNIP_CANCELLED' });
  });

  test('cancels on right-click contextmenu', async () => {
    const mod = await import('../../src/content/snip-overlay');
    document.documentElement.querySelectorAll(`#${SNIP_HOST_ID}`).forEach((el) => el.remove());
    mod.mountSnipOverlay(document);

    window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

    expect(document.getElementById(SNIP_HOST_ID)).toBeNull();
    expect(sendMessageMock).toHaveBeenCalledWith({ type: 'SNIP_CANCELLED' });
  });

  test('waits two requestAnimationFrame ticks after removing overlay before sending SNIP_COMPLETE', async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const attachSpy = vi.spyOn(HTMLElement.prototype, 'attachShadow');

    const mod = await import('../../src/content/snip-overlay');
    document.documentElement.querySelectorAll(`#${SNIP_HOST_ID}`).forEach((el) => el.remove());
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    mod.mountSnipOverlay(document);

    const shadow = attachSpy.mock.results[0]?.value as ShadowRoot;
    const scrim = shadow.querySelector('[data-role="scrim"]') as HTMLElement;
    const badge = shadow.querySelector('[data-role="badge"]') as HTMLElement;

    scrim.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 100, clientY: 80, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 220, clientY: 200, bubbles: true }));
    expect(badge.textContent).toBe('120 × 120');

    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: 220, clientY: 200, bubbles: true }));

    // Overlay must be removed immediately before any rAF resolves
    expect(document.getElementById(SNIP_HOST_ID)).toBeNull();
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(1);

    rafQueue.shift()!(16);
    await Promise.resolve();
    expect(sendMessageMock).not.toHaveBeenCalled();
    expect(rafQueue).toHaveLength(1);

    rafQueue.shift()!(32);
    await vi.waitFor(() => {
      expect(sendMessageMock).toHaveBeenCalledWith({
        type: 'SNIP_COMPLETE',
        cropRect: {
          x: 100,
          y: 80,
          width: 120,
          height: 120,
          devicePixelRatio: 2,
        },
      });
    });
  });
});
