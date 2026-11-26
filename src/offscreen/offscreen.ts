import { decodeBlobOrDataUrl } from '../core/qr-decoder';
import { DEFAULT_QR_STYLE, renderQrBlob } from '../core/qr-encoder';
import type { DecodedQrResult, QrStyleConfig, RuntimeMessage } from '../core/types';

export type OffscreenDecodeResponse =
  | { ok: true; results: DecodedQrResult[] }
  | { ok: false; error: string };

export type OffscreenRenderResponse =
  | { ok: true; dataUrl: string }
  | { ok: false; error: string };

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Converts a rendered QR `Blob` into a base64 `data:` URL so it can cross the
 * Chrome runtime messaging boundary cleanly.
 */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Failed to read blob as data URL'));
        }
      };
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
      reader.readAsDataURL(blob);
    });
  }

  const buffer = await blob.arrayBuffer();
  const mimeType = blob.type || 'application/octet-stream';
  return `data:${mimeType};base64,${uint8ArrayToBase64(new Uint8Array(buffer))}`;
}

/**
 * Processes `OFFSCREEN_DECODE` and `OFFSCREEN_RENDER_QR` messages inside the
 * MV3 offscreen document where DOM canvas and `BarcodeDetector` are available.
 */
export async function handleOffscreenMessage(
  message: RuntimeMessage,
): Promise<OffscreenDecodeResponse | OffscreenRenderResponse> {
  if (message.type === 'OFFSCREEN_DECODE') {
    const input = message.dataUrl ?? message.imageUrl;
    if (!input) {
      return { ok: false, error: 'Missing image source for decoding.' };
    }

    try {
      const results = await decodeBlobOrDataUrl(input, message.source, message.cropRect);
      return { ok: true, results };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to decode image.',
      };
    }
  }

  if (message.type === 'OFFSCREEN_RENDER_QR') {
    try {
      const style: QrStyleConfig = {
        ...DEFAULT_QR_STYLE,
        ...(message.style ?? {}),
      };
      const format = message.format ?? 'png';
      const sizePx = message.sizePx ?? 256;
      const blob = await renderQrBlob(message.content, style, format, sizePx);
      const dataUrl = await blobToDataUrl(blob);
      return { ok: true, dataUrl };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to render QR code.',
      };
    }
  }

  return { ok: false, error: 'Unsupported offscreen message.' };
}

/**
 * Registers the Chrome runtime listener for offscreen document requests.
 */
export function setupOffscreenListeners(): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) {
    return;
  }

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
    if (
      !message ||
      (message.type !== 'OFFSCREEN_DECODE' && message.type !== 'OFFSCREEN_RENDER_QR')
    ) {
      return false;
    }

    void (async () => {
      const response = await handleOffscreenMessage(message);
      sendResponse(response);
    })();

    return true;
  });
}

setupOffscreenListeners();
