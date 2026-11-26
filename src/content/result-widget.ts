import { t } from '../core/i18n';
import type { SupportedLocale } from '../core/i18n';
import { DEFAULT_QR_STYLE, createQrInstance, renderQrBlob } from '../core/qr-encoder';
import type { DecodedQrResult, RuntimeMessage } from '../core/types';
import { isSafeOpenableUrl, normalizeHttpUrl } from '../core/url-safety';
import {
  WIDGET_STYLES,
  copyBlobToClipboard,
  copyTextToClipboard,
  createCloseIconSvg,
  createQrIconSvg,
  downloadBlobAsFile,
  resolveModalPngBlob,
  resolveWidgetLocale,
} from './widget-helpers';

export const WIDGET_HOST_ID = 'qr-studio-widget-root';
const WIDGET_FLAG = '__qrStudioResultWidgetRegistered';
const MODAL_PREVIEW_SIZE_PX = 184;
const COPIED_RESET_MS = 1800;
const DEFENSIVE_HOST_CSS =
  'all: initial !important; position: fixed !important; z-index: 2147483647 !important; bottom: 0 !important; right: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; pointer-events: none !important;';

type WidgetMessage = Extract<
  RuntimeMessage,
  { type: 'SHOW_DECODE_TOAST' } | { type: 'SHOW_QR_MODAL' }
>;

let activeHost: HTMLElement | null = null;
let activeShadow: ShadowRoot | null = null;
let escListener: ((event: KeyboardEvent) => void) | null = null;
const resetTimers = new Set<number>();

function clearPendingTimers(): void {
  for (const id of resetTimers) {
    window.clearTimeout(id);
  }
  resetTimers.clear();
}

/**
 * Unmounts the active Shadow DOM result widget and removes its Escape listener.
 */
export function closeResultWidget(): void {
  clearPendingTimers();
  if (escListener) {
    window.removeEventListener('keydown', escListener, true);
    escListener = null;
  }
  if (activeHost) {
    activeHost.remove();
    activeHost = null;
    activeShadow = null;
  }
  document.getElementById(WIDGET_HOST_ID)?.remove();
}

function ensureWidgetMount(doc: Document): ShadowRoot | null {
  if (activeHost && activeHost.isConnected && activeShadow) {
    clearPendingTimers();
    return activeShadow;
  }

  closeResultWidget();
  const mountTarget = doc.documentElement ?? doc.body;
  if (!mountTarget) {
    return null;
  }

  const host = doc.createElement('div');
  host.id = WIDGET_HOST_ID;
  host.style.cssText = DEFENSIVE_HOST_CSS;
  const shadow = host.attachShadow({ mode: 'closed' });
  mountTarget.appendChild(host);

  escListener = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeResultWidget();
    }
  };
  window.addEventListener('keydown', escListener, true);

  activeHost = host;
  activeShadow = shadow;
  return shadow;
}

function setTemporaryButtonLabel(
  button: HTMLButtonElement,
  tempLabel: string,
  restLabel: string,
): void {
  button.textContent = tempLabel;
  const timerId = window.setTimeout(() => {
    resetTimers.delete(timerId);
    button.textContent = restLabel;
  }, COPIED_RESET_MS);
  resetTimers.add(timerId);
}

function looksLikeNonHttpScheme(text: string): boolean {
  return /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(text.trim());
}

function buildHeader(
  doc: Document,
  titleText: string,
  subtitleText: string | undefined,
  closeLabel: string,
): HTMLElement {
  const header = doc.createElement('div');
  header.className = 'header';

  const titleGroup = doc.createElement('div');
  titleGroup.className = 'title-group';

  const iconWrap = doc.createElement('span');
  iconWrap.className = 'title-icon';
  iconWrap.appendChild(createQrIconSvg(doc));

  const textWrap = doc.createElement('div');
  textWrap.style.minWidth = '0';

  const title = doc.createElement('h2');
  title.className = 'title';
  title.textContent = titleText;
  textWrap.appendChild(title);

  if (subtitleText && subtitleText.trim().length > 0) {
    const subtitle = doc.createElement('p');
    subtitle.className = 'subtitle';
    subtitle.textContent = subtitleText.trim();
    textWrap.appendChild(subtitle);
  }

  titleGroup.append(iconWrap, textWrap);

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'icon-btn';
  closeBtn.setAttribute('aria-label', closeLabel);
  closeBtn.setAttribute('data-action', 'close-icon');
  closeBtn.appendChild(createCloseIconSvg(doc));
  closeBtn.addEventListener('click', () => closeResultWidget());

  header.append(titleGroup, closeBtn);
  return header;
}

function createDecodedItemNode(
  doc: Document,
  item: DecodedQrResult,
  locale: SupportedLocale,
): HTMLElement {
  const itemCard = doc.createElement('div');
  itemCard.className = 'item-card';

  const payload = doc.createElement('pre');
  payload.className = 'payload';
  payload.textContent = item.text;
  itemCard.appendChild(payload);

  const safeHref = normalizeHttpUrl(item.text);
  const canOpen = isSafeOpenableUrl(item.text) && safeHref !== null;

  if (!canOpen && looksLikeNonHttpScheme(item.text)) {
    const warn = doc.createElement('p');
    warn.className = 'warn-note';
    warn.textContent = t('scan.unsafeUrl', locale);
    itemCard.appendChild(warn);
  }

  const actions = doc.createElement('div');
  actions.className = 'actions';

  const copyLabel = t('action.copyText', locale);
  const copyBtn = doc.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn';
  copyBtn.setAttribute('data-action', 'copy-text');
  copyBtn.textContent = copyLabel;
  copyBtn.addEventListener('click', () => {
    void (async () => {
      const ok = await copyTextToClipboard(item.text);
      if (ok) {
        setTemporaryButtonLabel(copyBtn, t('action.copied', locale), copyLabel);
      }
    })();
  });
  actions.appendChild(copyBtn);

  if (canOpen && safeHref) {
    const openLink = doc.createElement('a');
    openLink.className = 'btn btn-primary';
    openLink.href = safeHref;
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
    openLink.setAttribute('data-action', 'open-link');
    openLink.textContent = t('action.openLink', locale);
    actions.appendChild(openLink);
  }

  itemCard.appendChild(actions);
  return itemCard;
}

function mountCardIntoShadow(doc: Document, shadow: ShadowRoot, card: HTMLElement): void {
  shadow.replaceChildren();
  const styleEl = doc.createElement('style');
  styleEl.textContent = WIDGET_STYLES;

  const wrap = doc.createElement('div');
  wrap.className = 'wrap';
  wrap.appendChild(card);

  shadow.append(styleEl, wrap);
}

function renderDecodeToast(
  doc: Document,
  shadow: ShadowRoot,
  message: Extract<WidgetMessage, { type: 'SHOW_DECODE_TOAST' }>,
  locale: SupportedLocale,
): void {
  const closeLabel = t('nav.close', locale);
  const card = doc.createElement('div');
  card.className = 'card';
  card.appendChild(buildHeader(doc, t('overlay.toastTitle', locale), undefined, closeLabel));

  const body = doc.createElement('div');
  body.className = 'body';

  if (message.results.length === 0) {
    const errorBox = doc.createElement('p');
    errorBox.className = 'error-box';
    errorBox.textContent = message.error || t('scan.noQrFound', locale);
    body.appendChild(errorBox);
  } else {
    if (message.results.length > 1) {
      const countNote = doc.createElement('p');
      countNote.className = 'count-note';
      countNote.textContent = t('overlay.multipleCount', locale, {
        count: message.results.length,
      });
      body.appendChild(countNote);
    }

    for (const item of message.results) {
      body.appendChild(createDecodedItemNode(doc, item, locale));
    }
  }

  const footer = doc.createElement('div');
  footer.className = 'footer';
  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn';
  closeBtn.setAttribute('data-action', 'close');
  closeBtn.textContent = closeLabel;
  closeBtn.addEventListener('click', () => closeResultWidget());
  footer.appendChild(closeBtn);
  body.appendChild(footer);

  card.appendChild(body);
  mountCardIntoShadow(doc, shadow, card);
}

async function resolveExportPngBlob(
  doc: Document,
  content: string,
  pngDataUrl?: string,
): Promise<Blob> {
  try {
    return await resolveModalPngBlob(doc, content, pngDataUrl);
  } catch {
    return renderQrBlob(content, DEFAULT_QR_STYLE, 'png', 512);
  }
}

function renderQrModal(
  doc: Document,
  shadow: ShadowRoot,
  message: Extract<WidgetMessage, { type: 'SHOW_QR_MODAL' }>,
  locale: SupportedLocale,
): void {
  const closeLabel = t('nav.close', locale);
  const card = doc.createElement('div');
  card.className = 'card';
  card.appendChild(buildHeader(doc, t('overlay.quickQrTitle', locale), message.label, closeLabel));

  const body = doc.createElement('div');
  body.className = 'body';

  const hasContent = message.content.trim().length > 0;
  if (hasContent) {
    const frame = doc.createElement('div');
    frame.className = 'preview-frame';
    const qrPreview = createQrInstance(
      message.content,
      DEFAULT_QR_STYLE,
      MODAL_PREVIEW_SIZE_PX,
      'svg',
    );
    qrPreview.append(frame);
    body.appendChild(frame);
  }

  const payload = doc.createElement('pre');
  payload.className = 'payload';
  payload.textContent = message.content;
  body.appendChild(payload);

  const actions = doc.createElement('div');
  actions.className = 'actions';

  const copyPngLabel = t('action.copyImage', locale);
  const copyPngBtn = doc.createElement('button');
  copyPngBtn.type = 'button';
  copyPngBtn.className = 'btn';
  copyPngBtn.setAttribute('data-action', 'copy-png');
  copyPngBtn.textContent = copyPngLabel;
  copyPngBtn.disabled = !hasContent;
  copyPngBtn.addEventListener('click', () => {
    if (!hasContent) {
      return;
    }
    void (async () => {
      try {
        const blob = await resolveExportPngBlob(doc, message.content, message.pngDataUrl);
        const ok = await copyBlobToClipboard(blob);
        if (ok) {
          setTemporaryButtonLabel(copyPngBtn, t('action.copied', locale), copyPngLabel);
        }
      } catch {
        // Ignore clipboard rejection on restricted pages.
      }
    })();
  });
  actions.appendChild(copyPngBtn);

  const downloadBtn = doc.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.className = 'btn';
  downloadBtn.setAttribute('data-action', 'download-png');
  downloadBtn.textContent = t('action.downloadPng', locale);
  downloadBtn.disabled = !hasContent;
  downloadBtn.addEventListener('click', () => {
    if (!hasContent) {
      return;
    }
    void (async () => {
      try {
        const blob = await resolveExportPngBlob(doc, message.content, message.pngDataUrl);
        downloadBlobAsFile(doc, blob, 'qr-studio.png');
      } catch {
        // Ignore blob generation errors if content is invalid.
      }
    })();
  });
  actions.appendChild(downloadBtn);

  const studioBtn = doc.createElement('button');
  studioBtn.type = 'button';
  studioBtn.className = 'btn btn-primary';
  studioBtn.setAttribute('data-action', 'open-studio');
  studioBtn.textContent = t('action.openStudio', locale);
  studioBtn.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      void chrome.runtime.sendMessage({
        type: 'OPEN_STUDIO',
        content: message.content,
      } satisfies RuntimeMessage);
    }
    closeResultWidget();
  });
  actions.appendChild(studioBtn);

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn';
  closeBtn.setAttribute('data-action', 'close');
  closeBtn.textContent = closeLabel;
  closeBtn.addEventListener('click', () => closeResultWidget());
  actions.appendChild(closeBtn);

  body.appendChild(actions);
  card.appendChild(body);
  mountCardIntoShadow(doc, shadow, card);
}

/**
 * Renders a `SHOW_DECODE_TOAST` or `SHOW_QR_MODAL` message inside an isolated
 * closed-Shadow-DOM floating widget.
 */
export async function renderResultWidgetMessage(
  message: WidgetMessage,
  doc: Document = document,
): Promise<void> {
  const shadow = ensureWidgetMount(doc);
  if (!shadow) {
    return;
  }

  const locale = await resolveWidgetLocale();
  if (message.type === 'SHOW_DECODE_TOAST') {
    renderDecodeToast(doc, shadow, message, locale);
    return;
  }
  renderQrModal(doc, shadow, message, locale);
}

/**
 * Registers the `SHOW_DECODE_TOAST` and `SHOW_QR_MODAL` runtime listener once
 * per tab so repeated script injections never duplicate handlers.
 */
export function registerResultWidget(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) {
    return;
  }

  const globalFlags = globalThis as Record<string, unknown>;
  if (globalFlags[WIDGET_FLAG]) {
    return;
  }
  globalFlags[WIDGET_FLAG] = true;

  chrome.runtime.onMessage.addListener(
    (
      message: RuntimeMessage | undefined,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: { ok: boolean; error?: string }) => void,
    ) => {
      if (
        !message ||
        (message.type !== 'SHOW_DECODE_TOAST' && message.type !== 'SHOW_QR_MODAL')
      ) {
        return false;
      }

      void (async () => {
        try {
          await renderResultWidgetMessage(message, document);
          sendResponse({ ok: true });
        } catch (error) {
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : 'Unable to render widget.',
          });
        }
      })();

      return true;
    },
  );
}

registerResultWidget();
