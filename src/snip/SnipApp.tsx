import {
  IconCheck,
  IconCopy,
  IconCrop,
  IconExternalLink,
  IconRefresh,
  IconX,
} from '@tabler/icons-preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { resolveLocale, t } from '../core/i18n';
import { cropAndScaleRect, decodeBlobOrDataUrl } from '../core/qr-decoder';
import {
  addHistoryEntry,
  buildHistoryLabel,
  DEFAULT_SETTINGS,
  getSettings,
} from '../core/storage';
import type { CropRect, DecodedQrResult, ExtensionSettings } from '../core/types';
import { isSafeOpenableUrl, normalizeHttpUrl } from '../core/url-safety';

const PENDING_SNIP_KEY = 'pendingSnipScreenshot';

interface PendingSnipPayload {
  dataUrl: string;
  tabId: number;
  pageUrl: string;
  createdAt: number;
}

interface SelectionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function isValidPendingSnip(raw: unknown): raw is PendingSnipPayload {
  if (!raw || typeof raw !== 'object') {
    return false;
  }
  const candidate = raw as Partial<PendingSnipPayload>;
  return typeof candidate.dataUrl === 'string' && candidate.dataUrl.trim().length > 0;
}

function hasNonHttpScheme(text: string): boolean {
  const trimmed = text.trim();
  return /^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !isSafeOpenableUrl(trimmed);
}

/**
 * Fallback screenshot snip page used for PDF viewers and pages where content script injection is blocked.
 */
export default function SnipApp() {
  const imgRef = useRef<HTMLImageElement>(null);
  const dragOriginRef = useRef<{ x: number; y: number } | null>(null);
  const activeSelectionRef = useRef<SelectionRect | null>(null);

  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [screenshot, setScreenshot] = useState<PendingSnipPayload | null>(null);
  const [selection, setSelection] = useState<SelectionRect | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [results, setResults] = useState<DecodedQrResult[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const uiLanguage =
    typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
      ? chrome.i18n.getUILanguage()
      : undefined;
  const locale = resolveLocale(settings.locale, uiLanguage);

  useEffect(() => {
    let mounted = true;

    const loadInitial = async () => {
      try {
        const loadedSettings = await getSettings();
        if (mounted) {
          setSettings(loadedSettings);
        }
      } catch {
        // Keep default settings
      }

      if (typeof chrome !== 'undefined' && chrome.storage?.session?.get) {
        try {
          const stored = await chrome.storage.session.get(PENDING_SNIP_KEY);
          const payload = stored[PENDING_SNIP_KEY];
          if (mounted && isValidPendingSnip(payload)) {
            setScreenshot(payload);
          }
        } catch {
          // Treat storage read failure as missing screenshot
        }
      }

      if (mounted) {
        setLoading(false);
      }
    };

    void loadInitial();
    return () => {
      mounted = false;
    };
  }, []);

  const resetSelection = useCallback(() => {
    dragOriginRef.current = null;
    activeSelectionRef.current = null;
    setSelection(null);
    setResults([]);
    setStatusMessage(null);
  }, []);

  const toImagePoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const imgEl = imgRef.current;
    if (!imgEl) {
      return { x: Math.max(0, clientX), y: Math.max(0, clientY) };
    }
    const bounds = imgEl.getBoundingClientRect();
    const relX = clientX - bounds.left;
    const relY = clientY - bounds.top;
    if (bounds.width > 0 && bounds.height > 0) {
      return {
        x: Math.max(0, Math.min(bounds.width, relX)),
        y: Math.max(0, Math.min(bounds.height, relY)),
      };
    }
    return {
      x: Math.max(0, relX),
      y: Math.max(0, relY),
    };
  };

  const decodeSelection = useCallback(
    async (rect: SelectionRect) => {
      if (!screenshot) return;
      const imgEl = imgRef.current;
      const bounds = imgEl?.getBoundingClientRect();
      const renderedWidth = bounds?.width ?? 0;
      const naturalWidth = imgEl?.naturalWidth ?? 0;
      const naturalHeight = imgEl?.naturalHeight ?? 0;
      const scale = renderedWidth > 0 && naturalWidth > 0 ? naturalWidth / renderedWidth : 1;

      const cropRect: CropRect = {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        devicePixelRatio: scale,
      };

      const checkWidth =
        naturalWidth > 0 ? naturalWidth : Math.max(1, Math.ceil((rect.x + rect.width) * scale));
      const checkHeight =
        naturalHeight > 0 ? naturalHeight : Math.max(1, Math.ceil((rect.y + rect.height) * scale));

      if (!cropAndScaleRect(cropRect, checkWidth, checkHeight)) {
        activeSelectionRef.current = null;
        setSelection(null);
        setResults([]);
        setStatusMessage(t('scan.snipTooSmall', locale));
        return;
      }

      setDecoding(true);
      setStatusMessage(null);
      setResults([]);
      try {
        const decoded = await decodeBlobOrDataUrl(screenshot.dataUrl, 'snip', cropRect);
        if (decoded.length === 0) {
          setStatusMessage(t('scan.noQrFound', locale));
          return;
        }
        setResults(decoded);
        for (const item of decoded) {
          await addHistoryEntry({
            kind: 'scanned',
            content: item.text,
            label: buildHistoryLabel(item.text),
          });
        }
      } catch {
        setStatusMessage(t('scan.decodeFailed', locale));
      } finally {
        setDecoding(false);
      }
    },
    [screenshot, locale],
  );

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      const origin = dragOriginRef.current;
      if (!origin) return;
      const current = toImagePoint(event.clientX, event.clientY);
      const next: SelectionRect = {
        x: Math.min(origin.x, current.x),
        y: Math.min(origin.y, current.y),
        width: Math.abs(current.x - origin.x),
        height: Math.abs(current.y - origin.y),
      };
      activeSelectionRef.current = next;
      setSelection(next);
    };

    const handleMouseUp = (event: MouseEvent) => {
      const origin = dragOriginRef.current;
      if (!origin) return;
      const current = toImagePoint(event.clientX, event.clientY);
      const finalRect: SelectionRect = {
        x: Math.min(origin.x, current.x),
        y: Math.min(origin.y, current.y),
        width: Math.abs(current.x - origin.x),
        height: Math.abs(current.y - origin.y),
      };
      dragOriginRef.current = null;
      activeSelectionRef.current = finalRect;
      setSelection(finalRect);
      void decodeSelection(finalRect);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        resetSelection();
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [decodeSelection, resetSelection]);

  const handleStageMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || !screenshot) return;
    event.preventDefault();
    const start = toImagePoint(event.clientX, event.clientY);
    dragOriginRef.current = start;
    const initialRect: SelectionRect = { x: start.x, y: start.y, width: 0, height: 0 };
    activeSelectionRef.current = initialRect;
    setSelection(initialRect);
    setStatusMessage(null);
    setResults([]);
  };

  const handleCloseTab = async () => {
    if (typeof chrome !== 'undefined' && chrome.storage?.session?.remove) {
      try {
        await chrome.storage.session.remove(PENDING_SNIP_KEY);
      } catch {
        // Ignore cleanup errors on close
      }
    }
    window.close();
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 1500);
    } catch {
      // Clipboard write unavailable
    }
  };

  return (
    <div class="min-h-screen bg-surface-muted text-text-primary flex flex-col">
      <header class="bg-surface border-b border-border">
        <div class="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div class="flex items-center gap-2.5 min-w-0">
            <span class="inline-flex items-center justify-center w-7 h-7 rounded-[6px] bg-accent-subtle text-accent border border-accent/20 shrink-0">
              <IconCrop size={16} strokeWidth={1.75} />
            </span>
            <div class="min-w-0">
              <h1 class="text-sm font-semibold tracking-tight text-text-primary truncate">
                {t('overlay.snipTitle', locale)}
              </h1>
              {screenshot?.pageUrl && (
                <p class="text-[11px] font-mono text-text-muted truncate">
                  {t('snip.pageSource', locale, { url: screenshot.pageUrl })}
                </p>
              )}
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            {screenshot && (
              <button
                type="button"
                onClick={resetSelection}
                class="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted cursor-pointer"
              >
                <IconRefresh size={14} strokeWidth={1.75} />
                <span>{t('overlay.snipRetake', locale)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCloseTab()}
              class="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-[6px] border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-muted cursor-pointer"
            >
              <IconX size={14} strokeWidth={1.75} />
              <span>{t('snip.closeTab', locale)}</span>
            </button>
          </div>
        </div>
      </header>

      <main class="max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 flex-1 flex flex-col gap-4">
        {loading ? (
          <div class="p-6 text-xs text-text-muted bg-surface border border-border rounded-[8px]">
            {t('scan.scanning', locale)}
          </div>
        ) : !screenshot ? (
          <div class="p-8 text-center text-xs text-text-secondary bg-surface border border-border rounded-[8px]">
            {t('snip.emptyState', locale)}
          </div>
        ) : (
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <section class="lg:col-span-8 flex flex-col gap-2">
              <div class="px-3 py-2 text-xs text-text-secondary bg-surface border border-border rounded-[6px]">
                {t('scan.snipHint', locale)}
              </div>

              <div class="p-2 bg-surface border border-border rounded-[8px] overflow-auto">
                <div
                  data-testid="snip-stage"
                  onMouseDown={handleStageMouseDown}
                  class="relative inline-block select-none cursor-crosshair max-w-full"
                >
                  <img
                    ref={imgRef}
                    src={screenshot.dataUrl}
                    alt={t('snip.imageAlt', locale)}
                    draggable={false}
                    class="block max-w-full h-auto rounded-[6px] select-none"
                  />

                  {selection && (
                    <div
                      data-testid="snip-selection"
                      style={{
                        left: `${selection.x}px`,
                        top: `${selection.y}px`,
                        width: `${selection.width}px`,
                        height: `${selection.height}px`,
                      }}
                      class="absolute pointer-events-none border-2 border-accent bg-accent/10 rounded-[2px]"
                    />
                  )}
                </div>
              </div>
            </section>

            <aside class="lg:col-span-4 flex flex-col gap-3">
              <div class="p-4 bg-surface border border-border rounded-[8px] flex flex-col gap-3">
                <h2 class="text-xs font-semibold text-text-primary">
                  {t('scan.resultsTitle', locale)}
                </h2>

                {decoding && (
                  <p class="text-xs text-text-muted">{t('snip.decoding', locale)}</p>
                )}

                {statusMessage && (
                  <p
                    role="status"
                    class="px-2.5 py-2 text-xs text-warning bg-warning-bg border border-warning/30 rounded-[6px]"
                  >
                    {statusMessage}
                  </p>
                )}

                {!decoding && results.length === 0 && !statusMessage && (
                  <p class="text-xs text-text-muted">{t('scan.snipHint', locale)}</p>
                )}

                {results.map((item, idx) => {
                  const key = `${idx}:${item.text}`;
                  const safeHref = isSafeOpenableUrl(item.text)
                    ? normalizeHttpUrl(item.text)
                    : null;
                  const unsafeScheme = !safeHref && hasNonHttpScheme(item.text);

                  return (
                    <article
                      key={key}
                      class="p-3 bg-surface-muted border border-border rounded-[6px] flex flex-col gap-2"
                    >
                      <div class="flex items-center justify-between gap-2">
                        <span class="px-1.5 py-0.5 text-[10px] font-medium rounded-[4px] bg-surface text-text-secondary border border-border">
                          {t('scan.sourceSnip', locale)}
                        </span>
                        {unsafeScheme && (
                          <span class="text-[10px] font-medium text-warning">
                            {t('scan.unsafeUrl', locale)}
                          </span>
                        )}
                      </div>

                      <p class="text-xs font-mono text-text-primary break-all bg-surface border border-border rounded-[6px] px-2.5 py-2">
                        {item.text}
                      </p>

                      <div class="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyText(key, item.text)}
                          class="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-subtle cursor-pointer"
                        >
                          {copiedKey === key ? (
                            <IconCheck size={13} strokeWidth={1.75} class="text-accent" />
                          ) : (
                            <IconCopy size={13} strokeWidth={1.75} />
                          )}
                          <span>
                            {copiedKey === key
                              ? t('action.copied', locale)
                              : t('action.copyText', locale)}
                          </span>
                        </button>

                        {safeHref && (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            class="h-7 px-2.5 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] bg-accent text-white hover:bg-accent-hover"
                          >
                            <IconExternalLink size={13} strokeWidth={1.75} />
                            <span>{t('action.openLink', locale)}</span>
                          </a>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
