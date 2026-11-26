import { resolveLocale, t } from '../core/i18n';
import type { CropRect, RuntimeMessage } from '../core/types';

export const SNIP_HOST_ID = 'qr-studio-snip-root';
const MIN_SELECTION_CSS_PX = 8;

const SNIP_STYLES = `
  :host {
    all: initial;
  }
  .scrim {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100vh;
    background: rgba(24, 24, 27, 0.45);
    cursor: crosshair;
    user-select: none;
    -webkit-user-select: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  .scrim.selecting {
    background: transparent;
  }
  .hint {
    position: fixed;
    top: 16px;
    left: 50%;
    transform: translateX(-50%);
    background: #18181B;
    color: #FAFAFA;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 6px;
    padding: 6px 12px;
    font-size: 12px;
    font-weight: 500;
    line-height: 1.3;
    letter-spacing: 0.01em;
    pointer-events: none;
    box-shadow: 0 8px 20px -6px rgba(24, 24, 27, 0.35);
    white-space: nowrap;
  }
  .selection {
    position: fixed;
    display: none;
    box-sizing: border-box;
    border: 1.5px solid #0F766E;
    background: transparent;
    box-shadow: 0 0 0 9999px rgba(24, 24, 27, 0.45);
    pointer-events: none;
  }
  .selection.visible {
    display: block;
  }
  .badge {
    position: fixed;
    display: none;
    background: #18181B;
    color: #FAFAFA;
    border: 1px solid rgba(255, 255, 255, 0.16);
    border-radius: 6px;
    padding: 4px 7px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    pointer-events: none;
    white-space: nowrap;
  }
  .badge.visible {
    display: block;
  }
`;

function nextAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function sendRuntimeMessageSafe(message: RuntimeMessage): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return;
  }
  try {
    await chrome.runtime.sendMessage(message);
  } catch {
    // Ignore errors when the extension background is unavailable.
  }
}

function getSnipLocale(): 'vi' | 'en' {
  const uiLang =
    typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
      ? chrome.i18n.getUILanguage()
      : undefined;
  return resolveLocale('auto', uiLang);
}

/**
 * Mounts an isolated closed-Shadow-DOM region snip overlay on `doc`.
 * Returns `false` if an overlay is already mounted or the document lacks a root.
 */
export function mountSnipOverlay(doc: Document = document): boolean {
  if (doc.getElementById(SNIP_HOST_ID)) {
    return false;
  }

  const mountTarget = doc.documentElement ?? doc.body;
  if (!mountTarget) {
    return false;
  }

  const locale = getSnipLocale();
  const host = doc.createElement('div');
  host.id = SNIP_HOST_ID;
  host.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;pointer-events:auto;';

  const shadow = host.attachShadow({ mode: 'closed' });

  const styleEl = doc.createElement('style');
  styleEl.textContent = SNIP_STYLES;

  const scrim = doc.createElement('div');
  scrim.className = 'scrim';
  scrim.setAttribute('data-role', 'scrim');

  const hint = doc.createElement('div');
  hint.className = 'hint';
  hint.textContent = t('scan.snipHint', locale);

  const selection = doc.createElement('div');
  selection.className = 'selection';
  selection.setAttribute('data-role', 'selection');

  const badge = doc.createElement('div');
  badge.className = 'badge';
  badge.setAttribute('data-role', 'badge');

  scrim.append(hint, selection, badge);
  shadow.append(styleEl, scrim);
  mountTarget.appendChild(host);

  let active = true;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let endX = 0;
  let endY = 0;

  const computeRect = (): { x: number; y: number; width: number; height: number } => {
    const x = Math.min(startX, endX);
    const y = Math.min(startY, endY);
    const width = Math.abs(endX - startX);
    const height = Math.abs(endY - startY);
    return { x, y, width, height };
  };

  const renderSelection = (): void => {
    const { x, y, width, height } = computeRect();
    selection.style.left = `${x}px`;
    selection.style.top = `${y}px`;
    selection.style.width = `${width}px`;
    selection.style.height = `${height}px`;

    const roundedW = Math.round(width);
    const roundedH = Math.round(height);
    badge.textContent = `${roundedW} \u00d7 ${roundedH}`;

    const winWidth = doc.defaultView?.innerWidth ?? 1280;
    const winHeight = doc.defaultView?.innerHeight ?? 720;
    const badgeLeft = Math.min(Math.max(8, x + width - 78), Math.max(8, winWidth - 96));
    const belowY = y + height + 8;
    const badgeTop = belowY + 26 <= winHeight ? belowY : Math.max(8, y - 28);
    badge.style.left = `${badgeLeft}px`;
    badge.style.top = `${badgeTop}px`;
  };

  const cleanup = (): void => {
    if (!active) {
      return;
    }
    active = false;
    dragging = false;
    scrim.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('contextmenu', onContextMenu, true);
    host.remove();
  };

  const cancelSnip = (): void => {
    cleanup();
    void sendRuntimeMessageSafe({ type: 'SNIP_CANCELLED' });
  };

  const onMouseDown = (event: MouseEvent): void => {
    if (!active) {
      return;
    }
    if (event.button === 2) {
      event.preventDefault();
      event.stopPropagation();
      cancelSnip();
      return;
    }
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    dragging = true;
    startX = event.clientX;
    startY = event.clientY;
    endX = event.clientX;
    endY = event.clientY;
    scrim.classList.add('selecting');
    selection.classList.add('visible');
    badge.classList.add('visible');
    renderSelection();
  };

  const onMouseMove = (event: MouseEvent): void => {
    if (!active || !dragging) {
      return;
    }
    endX = event.clientX;
    endY = event.clientY;
    renderSelection();
  };

  const onMouseUp = (event: MouseEvent): void => {
    if (!active || !dragging) {
      return;
    }
    endX = event.clientX;
    endY = event.clientY;
    const rect = computeRect();
    cleanup();

    if (rect.width < MIN_SELECTION_CSS_PX || rect.height < MIN_SELECTION_CSS_PX) {
      void sendRuntimeMessageSafe({ type: 'SNIP_CANCELLED' });
      return;
    }

    const cropRect: CropRect = {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      devicePixelRatio: window.devicePixelRatio || 1,
    };

    void (async () => {
      await nextAnimationFrame();
      await nextAnimationFrame();
      await sendRuntimeMessageSafe({ type: 'SNIP_COMPLETE', cropRect });
    })();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!active || event.key !== 'Escape') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    cancelSnip();
  };

  const onContextMenu = (event: MouseEvent): void => {
    if (!active) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    cancelSnip();
  };

  scrim.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('contextmenu', onContextMenu, true);

  return true;
}

if (typeof document !== 'undefined') {
  mountSnipOverlay(document);
}
