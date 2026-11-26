import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconCrop,
  IconExternalLink,
  IconQrcode,
  IconRefresh,
  IconUpload,
} from '@tabler/icons-preact';
import { useCallback, useEffect, useId, useRef, useState } from 'preact/hooks';
import type { MessageKey, SupportedLocale } from '../../core/i18n';
import { t } from '../../core/i18n';
import { decodeBlobOrDataUrl } from '../../core/qr-decoder';
import { addHistoryEntry, buildHistoryLabel } from '../../core/storage';
import type { DecodedQrResult, DecodedQrSource } from '../../core/types';
import { classifyTabAccess, isSafeOpenableUrl, normalizeHttpUrl } from '../../core/url-safety';

export interface ActiveTabSummary {
  id?: number;
  url: string;
}

export interface ScanTabProps {
  activeTab?: ActiveTabSummary | null;
  isActive?: boolean;
  locale: SupportedLocale;
  onRecreateQr: (content: string) => void;
  onHistoryUpdated?: () => void;
}

interface DomScanReply {
  ok?: boolean;
  results?: DecodedQrResult[];
  taintedCount?: number;
  error?: string;
}

interface SnipReply {
  ok?: boolean;
  error?: string;
}

const SOURCE_KEY_MAP: Record<DecodedQrSource, MessageKey> = {
  dom: 'scan.sourceDom',
  snip: 'scan.sourceSnip',
  file: 'scan.sourceFile',
  clipboard: 'scan.sourceClipboard',
  'context-menu': 'scan.sourceContextMenu',
};

function hasNonHttpScheme(text: string): boolean {
  const trimmed = text.trim();
  return /^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !isSafeOpenableUrl(trimmed);
}

async function persistScannedResults(results: DecodedQrResult[]): Promise<void> {
  for (const item of results) {
    await addHistoryEntry({
      kind: 'scanned',
      content: item.text,
      label: buildHistoryLabel(item.text),
    });
  }
}

/**
 * Popup Scan tab providing page DOM scanning, region snip trigger, and file/clipboard QR decoding.
 */
export default function ScanTab({
  activeTab: providedTab,
  isActive = true,
  locale,
  onRecreateQr,
  onHistoryUpdated,
}: ScanTabProps) {
  const fileInputId = useId();
  const autoScannedKeyRef = useRef<string | null>(null);

  const [queriedTab, setQueriedTab] = useState<ActiveTabSummary | null>(null);
  const [scanningDom, setScanningDom] = useState(false);
  const [domResults, setDomResults] = useState<DecodedQrResult[]>([]);
  const [taintedCount, setTaintedCount] = useState(0);
  const [domError, setDomError] = useState<string | null>(null);

  const [fileResults, setFileResults] = useState<DecodedQrResult[]>([]);
  const [fileMessage, setFileMessage] = useState<string | null>(null);
  const [decodingFile, setDecodingFile] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [snipError, setSnipError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (providedTab !== undefined) {
      return;
    }

    let mounted = true;
    const loadTab = async () => {
      if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
        if (mounted) {
          setQueriedTab({ url: '' });
        }
        return;
      }
      try {
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        const first = tabs[0];
        if (mounted) {
          setQueriedTab({ id: first?.id, url: first?.url ?? '' });
        }
      } catch {
        if (mounted) {
          setQueriedTab({ url: '' });
        }
      }
    };

    void loadTab();
    return () => {
      mounted = false;
    };
  }, [providedTab]);

  const resolvedTab = providedTab === undefined ? queriedTab : providedTab;
  const tabAccess = resolvedTab ? classifyTabAccess(resolvedTab.url) : 'restricted';

  const runDomScan = useCallback(async () => {
    if (!resolvedTab || typeof resolvedTab.id !== 'number') {
      return;
    }
    if (classifyTabAccess(resolvedTab.url) !== 'scriptable') {
      return;
    }
    if (typeof chrome === 'undefined' || !chrome.scripting?.executeScript || !chrome.tabs?.sendMessage) {
      return;
    }

    setScanningDom(true);
    setDomError(null);
    try {
      await chrome.scripting.executeScript({
        target: { tabId: resolvedTab.id },
        files: ['content/dom-scanner.js'],
      });
      const reply = (await chrome.tabs.sendMessage(resolvedTab.id, {
        type: 'SCAN_PAGE_QRS',
      })) as DomScanReply | undefined;

      if (reply?.ok) {
        const nextResults = Array.isArray(reply.results) ? reply.results : [];
        setDomResults(nextResults);
        setTaintedCount(typeof reply.taintedCount === 'number' ? reply.taintedCount : 0);
        if (nextResults.length > 0) {
          await persistScannedResults(nextResults);
          onHistoryUpdated?.();
        }
      } else {
        setDomResults([]);
        setTaintedCount(0);
        if (reply?.error) {
          setDomError(reply.error);
        }
      }
    } catch {
      setDomResults([]);
      setTaintedCount(0);
    } finally {
      setScanningDom(false);
    }
  }, [resolvedTab, onHistoryUpdated]);

  useEffect(() => {
    if (!isActive || !resolvedTab || tabAccess !== 'scriptable') {
      return;
    }
    const key = `${resolvedTab.id ?? 'none'}:${resolvedTab.url}`;
    if (autoScannedKeyRef.current === key) {
      return;
    }
    autoScannedKeyRef.current = key;
    void runDomScan();
  }, [isActive, resolvedTab, tabAccess, runDomScan]);

  const decodeInputBlob = useCallback(
    async (blob: Blob, source: 'file' | 'clipboard') => {
      setDecodingFile(true);
      setFileMessage(null);
      try {
        const decoded = await decodeBlobOrDataUrl(blob, source);
        if (decoded.length === 0) {
          setFileResults([]);
          setFileMessage(t('scan.noQrFound', locale));
          return;
        }
        setFileResults(decoded);
        await persistScannedResults(decoded);
        onHistoryUpdated?.();
      } catch {
        setFileResults([]);
        setFileMessage(t('scan.decodeFailed', locale));
      } finally {
        setDecodingFile(false);
      }
    },
    [locale, onHistoryUpdated],
  );

  useEffect(() => {
    if (!isActive) {
      return;
    }

    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (items) {
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (item && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              void decodeInputBlob(file, 'clipboard');
              return;
            }
          }
        }
      }
      const fallbackFile = event.clipboardData?.files?.[0];
      if (fallbackFile) {
        void decodeInputBlob(fallbackFile, 'clipboard');
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [isActive, decodeInputBlob]);

  const handleStartSnip = async () => {
    if (tabAccess === 'restricted' || !resolvedTab) {
      return;
    }
    setSnipError(null);
    try {
      const reply = (await chrome.runtime.sendMessage({
        type: 'START_REGION_SNIP',
        tabId: resolvedTab.id,
      })) as SnipReply | undefined;

      if (reply?.ok === false) {
        setSnipError(reply.error ?? t('action.exportFailed', locale));
        return;
      }
      window.close();
    } catch (err) {
      setSnipError(err instanceof Error ? err.message : t('action.exportFailed', locale));
    }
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

  const handleOpenSafeUrl = (event: MouseEvent, href: string) => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      event.preventDefault();
      void chrome.tabs.create({ url: href });
    }
  };

  const combinedResults = [...fileResults, ...domResults];
  const snipDisabled = !resolvedTab || tabAccess === 'restricted';

  return (
    <div class="p-3 flex flex-col gap-3">
      <section class="p-3 bg-surface border border-border rounded-[8px] flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-xs font-semibold text-text-primary">{t('scan.pageSection', locale)}</h2>
          {tabAccess === 'scriptable' && (
            <button
              type="button"
              disabled={scanningDom}
              onClick={() => void runDomScan()}
              class="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
            >
              <IconRefresh size={13} strokeWidth={1.75} />
              <span>{t('action.rescan', locale)}</span>
            </button>
          )}
        </div>

        {tabAccess === 'restricted' && (
          <p class="text-[11px] text-text-secondary bg-surface-muted border border-border rounded-[6px] px-2.5 py-2">
            {t('scan.restrictedPage', locale)}
          </p>
        )}

        {tabAccess === 'pdf-or-embed' && (
          <p class="text-[11px] text-warning bg-warning-bg border border-warning/30 rounded-[6px] px-2.5 py-2">
            {t('scan.pdfNotice', locale)}
          </p>
        )}

        {tabAccess === 'scriptable' && scanningDom && (
          <p class="text-[11px] text-text-muted">{t('scan.scanning', locale)}</p>
        )}

        {tabAccess === 'scriptable' && !scanningDom && domResults.length === 0 && !domError && (
          <p class="text-[11px] text-text-muted">{t('scan.pageEmpty', locale)}</p>
        )}

        {domError && (
          <p role="alert" class="text-[11px] text-danger bg-danger-bg border border-danger/30 rounded-[6px] px-2.5 py-1.5">
            {domError}
          </p>
        )}

        {taintedCount > 0 && (
          <div class="flex items-start gap-1.5 px-2.5 py-1.5 text-[11px] text-warning bg-warning-bg border border-warning/30 rounded-[6px]">
            <IconAlertTriangle size={14} strokeWidth={1.75} class="shrink-0 mt-0.5" />
            <span>{t('scan.taintedNotice', locale, { count: taintedCount })}</span>
          </div>
        )}
      </section>

      <section class="p-3 bg-surface border border-border rounded-[8px] flex flex-col gap-2">
        <h2 class="text-xs font-semibold text-text-primary">{t('scan.snipSection', locale)}</h2>
        <button
          type="button"
          disabled={snipDisabled}
          onClick={() => void handleStartSnip()}
          class="h-8 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-[6px] bg-accent text-white hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <IconCrop size={15} strokeWidth={1.75} />
          <span>{t('scan.snipButton', locale)}</span>
        </button>
        {tabAccess === 'restricted' && (
          <p class="text-[11px] text-text-muted">{t('scan.snipBlocked', locale)}</p>
        )}
        {snipError && (
          <p role="alert" class="text-[11px] text-danger bg-danger-bg border border-danger/30 rounded-[6px] px-2.5 py-1.5">
            {snipError}
          </p>
        )}
      </section>

      <section class="p-3 bg-surface border border-border rounded-[8px] flex flex-col gap-2">
        <h2 class="text-xs font-semibold text-text-primary">{t('scan.fileSection', locale)}</h2>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer?.files?.[0];
            if (file) {
              void decodeInputBlob(file, 'file');
            }
          }}
          class={`p-2.5 rounded-[6px] border border-dashed transition-colors ${
            dragging
              ? 'border-accent bg-accent-subtle/50'
              : 'border-border-strong bg-surface-muted'
          }`}
        >
          <p class="text-[11px] text-text-secondary mb-2">{t('scan.dropPrompt', locale)}</p>

          <label
            htmlFor={fileInputId}
            class="block text-[11px] font-medium text-text-secondary mb-1"
          >
            {t('scan.fileLabel', locale)}
          </label>
          <div class="flex items-center gap-2">
            <IconUpload size={14} strokeWidth={1.75} class="text-text-muted shrink-0" />
            <input
              id={fileInputId}
              type="file"
              accept="image/*,.svg"
              disabled={decodingFile}
              onChange={(e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                if (file) {
                  void decodeInputBlob(file, 'file');
                }
                input.value = '';
              }}
              class="block w-full text-[11px] text-text-secondary file:mr-2 file:py-1 file:px-2 file:rounded-[6px] file:border file:border-border file:bg-surface file:text-[11px] file:font-medium file:text-text-primary hover:file:bg-surface-subtle cursor-pointer"
            />
          </div>
        </div>

        {fileMessage && (
          <p class="text-[11px] text-text-secondary bg-surface-muted border border-border rounded-[6px] px-2.5 py-1.5">
            {fileMessage}
          </p>
        )}
      </section>

      {combinedResults.length > 0 && (
        <section class="flex flex-col gap-2">
          <h2 class="text-xs font-semibold text-text-primary">{t('scan.resultsTitle', locale)}</h2>

          {combinedResults.map((item, idx) => {
            const key = `${item.source}:${idx}:${item.text}`;
            const safeHref = isSafeOpenableUrl(item.text) ? normalizeHttpUrl(item.text) : null;
            const unsafeScheme = !safeHref && hasNonHttpScheme(item.text);

            return (
              <article
                key={key}
                class="p-2.5 bg-surface border border-border rounded-[8px] flex flex-col gap-2"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="px-1.5 py-0.5 text-[10px] font-medium rounded-[4px] bg-surface-subtle text-text-secondary border border-border">
                    {t(SOURCE_KEY_MAP[item.source], locale)}
                  </span>
                  {unsafeScheme && (
                    <span class="text-[10px] font-medium text-warning">
                      {t('scan.unsafeUrl', locale)}
                    </span>
                  )}
                </div>

                <p class="text-xs font-mono text-text-primary break-all bg-surface-muted border border-border rounded-[6px] px-2 py-1.5">
                  {item.text}
                </p>

                <div class="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyText(key, item.text)}
                    class="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted cursor-pointer"
                  >
                    {copiedKey === key ? (
                      <IconCheck size={13} strokeWidth={1.75} class="text-accent" />
                    ) : (
                      <IconCopy size={13} strokeWidth={1.75} />
                    )}
                    <span>
                      {copiedKey === key ? t('action.copied', locale) : t('action.copyText', locale)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onRecreateQr(item.text)}
                    class="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted cursor-pointer"
                  >
                    <IconQrcode size={13} strokeWidth={1.75} />
                    <span>{t('action.recreateQr', locale)}</span>
                  </button>

                  {safeHref && (
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => handleOpenSafeUrl(e, safeHref)}
                      class="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] bg-accent text-white hover:bg-accent-hover"
                    >
                      <IconExternalLink size={13} strokeWidth={1.75} />
                      <span>{t('action.openLink', locale)}</span>
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
