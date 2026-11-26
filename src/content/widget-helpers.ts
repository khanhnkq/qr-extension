import { resolveLocale } from '../core/i18n';
import type { SupportedLocale } from '../core/i18n';
import { getSettings } from '../core/storage';

export const WIDGET_STYLES = `
  :host {
    all: initial;
  }
  .wrap {
    position: fixed;
    bottom: 20px;
    right: 20px;
    width: min(360px, calc(100vw - 32px));
    z-index: 2147483647;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #18181B;
    box-sizing: border-box;
  }
  .card {
    background: #FFFFFF;
    border: 1px solid #E4E4E7;
    border-radius: 8px;
    box-shadow: 0 12px 28px -8px rgba(24, 24, 27, 0.14), 0 4px 10px -4px rgba(24, 24, 27, 0.06);
    overflow: hidden;
  }
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    background: #FAFAFA;
    border-bottom: 1px solid #E4E4E7;
  }
  .title-group {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .title-icon {
    flex-shrink: 0;
    color: #0F766E;
    display: inline-flex;
  }
  .title {
    font-size: 13px;
    font-weight: 600;
    color: #18181B;
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .subtitle {
    font-size: 11px;
    color: #52525B;
    margin: 2px 0 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .icon-btn {
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    border-radius: 6px;
    background: transparent;
    color: #52525B;
    cursor: pointer;
    padding: 0;
  }
  .icon-btn:hover {
    background: #F4F4F5;
    color: #18181B;
  }
  .body {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .count-note {
    font-size: 11px;
    font-weight: 600;
    color: #0F766E;
    margin: 0;
  }
  .item-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .item-card + .item-card {
    padding-top: 10px;
    border-top: 1px solid #E4E4E7;
  }
  .payload {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
    line-height: 1.45;
    color: #18181B;
    background: #FAFAFA;
    border: 1px solid #E4E4E7;
    border-radius: 6px;
    padding: 8px 10px;
    word-break: break-all;
    max-height: 120px;
    overflow-y: auto;
    user-select: text;
    -webkit-user-select: text;
    margin: 0;
  }
  .warn-note {
    font-size: 11px;
    color: #92400E;
    background: #FFFBEB;
    border: 1px solid #FDE68A;
    border-radius: 6px;
    padding: 6px 8px;
    margin: 0;
  }
  .error-box {
    font-size: 12px;
    line-height: 1.45;
    color: #991B1B;
    background: #FEF2F2;
    border: 1px solid #FECACA;
    border-radius: 6px;
    padding: 8px 10px;
    margin: 0;
  }
  .preview-frame {
    display: flex;
    align-items: center;
    justify-content: center;
    background: #FAFAFA;
    border: 1px solid #E4E4E7;
    border-radius: 6px;
    padding: 12px;
  }
  .preview-img {
    display: block;
    width: 184px;
    height: 184px;
    object-fit: contain;
    background: #FFFFFF;
    border-radius: 4px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
    text-decoration: none;
    border: 1px solid #E4E4E7;
    background: #FFFFFF;
    color: #18181B;
    box-sizing: border-box;
  }
  .btn:hover:not(:disabled) {
    background: #FAFAFA;
    border-color: #D4D4D8;
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-primary {
    background: #0F766E;
    border-color: #0F766E;
    color: #FFFFFF;
  }
  .btn-primary:hover:not(:disabled) {
    background: #115E59;
    border-color: #115E59;
  }
  .footer {
    display: flex;
    justify-content: flex-end;
    padding-top: 2px;
  }
`;

export const QR_ICON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3z"/><path d="M20 14v3h-3"/><path d="M14 20h3"/><path d="M20 20h1"/></svg>';

export const CLOSE_ICON_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>';

/**
 * Resolves the UI locale from stored extension settings with browser fallback.
 */
export async function resolveWidgetLocale(): Promise<SupportedLocale> {
  const uiLang =
    typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
      ? chrome.i18n.getUILanguage()
      : undefined;
  try {
    const settings = await getSettings();
    return resolveLocale(settings.locale, uiLang);
  } catch {
    return resolveLocale('auto', uiLang);
  }
}

/**
 * Copies plain text via Clipboard API with a hidden textarea fallback.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
  const parent = document.body ?? document.documentElement;
  if (!parent) {
    return false;
  }
  parent.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || commaIdx === -1) {
    return null;
  }
  const header = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (!header.endsWith(';base64')) {
    return null;
  }
  const mimeType = header.slice(0, -7) || 'image/png';
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Copies a base64 PNG `data:` URL to the clipboard without invoking `fetch`.
 */
export async function copyPngDataUrlToClipboard(dataUrl: string): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  const blob = dataUrlToBlob(dataUrl);
  if (!blob) {
    return false;
  }
  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
    return true;
  } catch {
    return false;
  }
}
