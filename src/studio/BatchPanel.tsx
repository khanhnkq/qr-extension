import {
  IconAlertTriangle,
  IconDownload,
  IconFileSpreadsheet,
} from '@tabler/icons-preact';
import JSZip from 'jszip';
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import { type BatchItem, parseBatchInput } from '../core/batch-parser';
import type { SupportedLocale } from '../core/i18n';
import { t } from '../core/i18n';
import { createQrInstance, renderQrBlob } from '../core/qr-encoder';
import type { QrStyleConfig } from '../core/types';

export interface BatchPanelProps {
  style: QrStyleConfig;
  defaultFormat: 'png' | 'svg';
  defaultSize: 256 | 512 | 1024 | 2048;
  locale: SupportedLocale;
}

const BATCH_CHUNK_SIZE = 10;
const CONFIRM_THRESHOLD = 200;
const EXPORT_SIZES: ReadonlyArray<256 | 512 | 1024 | 2048> = [256, 512, 1024, 2048];

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

async function readTextFile(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

function triggerZipDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}

function BatchPreviewCard(props: { item: BatchItem; style: QrStyleConfig }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.replaceChildren();
    const instance = createQrInstance(props.item.content, props.style, 88, 'svg');
    instance.append(container);
    return () => {
      container.replaceChildren();
    };
  }, [props.item.content, props.style]);

  return (
    <article
      data-testid="batch-preview-item"
      class="p-2.5 bg-surface border border-border rounded-[8px] flex flex-col gap-2"
    >
      <div class="flex items-center justify-center p-2 bg-surface-muted border border-border rounded-[6px]">
        <div
          ref={containerRef}
          class="w-[88px] h-[88px] flex items-center justify-center bg-white rounded-[6px] overflow-hidden"
        />
      </div>
      <div class="flex flex-col gap-0.5 min-w-0">
        <span class="text-xs font-mono font-medium text-text-primary truncate">
          {props.item.filename}
        </span>
        <span class="text-[11px] font-mono text-text-muted truncate">
          {props.item.content}
        </span>
      </div>
    </article>
  );
}

/**
 * Batch QR workspace for parsing multiline/CSV lists, chunked preview rendering, and ZIP export.
 */
export default function BatchPanel({
  style,
  defaultFormat,
  defaultSize,
  locale,
}: BatchPanelProps) {
  const textareaId = useId();
  const fileInputId = useId();
  const formatSelectId = useId();
  const sizeSelectId = useId();

  const [rawInput, setRawInput] = useState('');
  const [format, setFormat] = useState<'png' | 'svg'>(defaultFormat);
  const [exportSize, setExportSize] = useState<256 | 512 | 1024 | 2048>(defaultSize);
  const [renderedCount, setRenderedCount] = useState(0);
  const [confirmingOverLimit, setConfirmingOverLimit] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setFormat(defaultFormat);
  }, [defaultFormat]);

  useEffect(() => {
    setExportSize(defaultSize);
  }, [defaultSize]);

  const parsed = useMemo(() => parseBatchInput(rawInput), [rawInput]);

  useEffect(() => {
    setConfirmingOverLimit(false);
    setExportError(null);
  }, [rawInput]);

  useEffect(() => {
    let cancelled = false;
    const total = parsed.items.length;

    if (total === 0) {
      setRenderedCount(0);
      return () => {
        cancelled = true;
      };
    }

    const firstLimit = Math.min(BATCH_CHUNK_SIZE, total);
    setRenderedCount(firstLimit);

    if (total <= BATCH_CHUNK_SIZE) {
      return () => {
        cancelled = true;
      };
    }

    const pumpChunks = async () => {
      let current = firstLimit;
      while (!cancelled && current < total) {
        await yieldToMain();
        if (cancelled) return;
        current = Math.min(current + BATCH_CHUNK_SIZE, total);
        setRenderedCount(current);
      }
    };

    void pumpChunks();
    return () => {
      cancelled = true;
    };
  }, [parsed.items]);

  const handleCsvUpload = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setExportError(null);
    try {
      const content = await readTextFile(file);
      setRawInput(content);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : t('action.exportFailed', locale));
    } finally {
      input.value = '';
    }
  };

  const runZipExport = async () => {
    if (parsed.items.length === 0 || exportProgress !== null) return;
    setConfirmingOverLimit(false);
    setExportError(null);
    setExportProgress({ done: 0, total: parsed.items.length });

    try {
      const zip = new JSZip();
      for (let i = 0; i < parsed.items.length; i += BATCH_CHUNK_SIZE) {
        const chunk = parsed.items.slice(i, i + BATCH_CHUNK_SIZE);
        for (const item of chunk) {
          const blob = await renderQrBlob(item.content, style, format, exportSize);
          const bytes = new Uint8Array(await blob.arrayBuffer());
          zip.file(`${item.filename}.${format}`, bytes);
        }
        setExportProgress({
          done: Math.min(i + chunk.length, parsed.items.length),
          total: parsed.items.length,
        });
        await yieldToMain();
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerZipDownload(zipBlob, `qr-batch-${parsed.items.length}.zip`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : t('action.exportFailed', locale));
    } finally {
      setExportProgress(null);
    }
  };

  const handleGenerateClick = () => {
    if (parsed.items.length === 0 || exportProgress !== null) return;
    if (parsed.items.length > CONFIRM_THRESHOLD && !confirmingOverLimit) {
      setConfirmingOverLimit(true);
      return;
    }
    void runZipExport();
  };

  const visibleItems = parsed.items.slice(0, renderedCount);
  const invalidPreview = parsed.invalidLines.slice(0, 10).join(', ');

  return (
    <div class="flex flex-col gap-4">
      <section class="p-4 bg-surface border border-border rounded-[8px] flex flex-col gap-3">
        <div class="flex flex-col gap-1">
          <label htmlFor={textareaId} class="block text-xs font-medium text-text-secondary">
            {t('studio.batchInputLabel', locale)}
          </label>
          <textarea
            id={textareaId}
            rows={7}
            value={rawInput}
            placeholder={t('studio.batchPlaceholder', locale)}
            onInput={(e) => setRawInput(e.currentTarget.value)}
            class="w-full px-3 py-2 text-xs font-mono bg-surface border border-border rounded-[6px] text-text-primary placeholder:text-text-muted focus:border-accent resize-y"
          />
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div class="flex flex-col gap-1">
            <label htmlFor={fileInputId} class="block text-[11px] font-medium text-text-secondary">
              {t('studio.batchUploadCsv', locale)}
            </label>
            <div class="flex items-center gap-2">
              <IconFileSpreadsheet size={15} strokeWidth={1.75} class="text-text-muted shrink-0" />
              <input
                id={fileInputId}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={(e) => {
                  void handleCsvUpload(e);
                }}
                class="block w-full text-[11px] text-text-secondary file:mr-2 file:h-8 file:px-2.5 file:rounded-[6px] file:border file:border-border file:bg-surface file:text-[11px] file:font-medium file:text-text-primary hover:file:bg-surface-muted cursor-pointer"
              />
            </div>
          </div>

          <div class="flex flex-col gap-1">
            <label htmlFor={formatSelectId} class="block text-[11px] font-medium text-text-secondary">
              {t('studio.batchFormat', locale)}
            </label>
            <select
              id={formatSelectId}
              value={format}
              onChange={(e) => setFormat(e.currentTarget.value as 'png' | 'svg')}
              class="w-full h-8 px-2 text-xs font-mono bg-surface border border-border rounded-[6px] text-text-primary focus:border-accent"
            >
              <option value="png">PNG</option>
              <option value="svg">SVG</option>
            </select>
          </div>

          <div class="flex flex-col gap-1">
            <label htmlFor={sizeSelectId} class="block text-[11px] font-medium text-text-secondary">
              {t('style.exportSize', locale)}
            </label>
            <select
              id={sizeSelectId}
              value={exportSize}
              onChange={(e) =>
                setExportSize(Number(e.currentTarget.value) as 256 | 512 | 1024 | 2048)
              }
              class="w-full h-8 px-2 text-xs font-mono tabular-nums bg-surface border border-border rounded-[6px] text-text-primary focus:border-accent"
            >
              {EXPORT_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="px-2 py-1 rounded-[6px] bg-surface-muted border border-border font-mono tabular-nums text-text-primary">
              {t('studio.batchCount', locale, { count: parsed.items.length })}
            </span>
            {parsed.invalidLines.length > 0 && (
              <span class="px-2 py-1 rounded-[6px] bg-warning-bg border border-warning/30 text-warning text-[11px] tabular-nums">
                {t('studio.batchInvalidLines', locale, { count: parsed.invalidLines.length })}{' '}
                ({t('studio.batchInvalidLineNumbers', locale, { lines: invalidPreview })})
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={parsed.items.length === 0 || exportProgress !== null}
            onClick={handleGenerateClick}
            class="h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-[6px] bg-accent text-white hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer tabular-nums"
          >
            <IconDownload size={14} strokeWidth={1.75} />
            <span>
              {exportProgress
                ? t('studio.batchGenerating', locale, exportProgress)
                : t('studio.batchGenerate', locale)}
            </span>
          </button>
        </div>

        {confirmingOverLimit && (
          <div
            role="alert"
            class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[6px] bg-warning-bg border border-warning/30 text-xs text-warning"
          >
            <div class="flex items-center gap-2">
              <IconAlertTriangle size={16} strokeWidth={1.75} class="shrink-0" />
              <span class="font-medium tabular-nums">
                {t('studio.batchOverLimit', locale, { count: parsed.items.length })}
              </span>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmingOverLimit(false)}
                class="h-7 px-2.5 text-xs font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted cursor-pointer"
              >
                {t('action.cancel', locale)}
              </button>
              <button
                type="button"
                onClick={() => void runZipExport()}
                class="h-7 px-2.5 text-xs font-medium rounded-[6px] bg-accent text-white hover:bg-accent-hover cursor-pointer"
              >
                {t('action.confirm', locale)}
              </button>
            </div>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            class="px-3 py-2 text-xs text-danger bg-danger-bg border border-danger/30 rounded-[6px]"
          >
            {exportError}
          </div>
        )}
      </section>

      <section class="flex flex-col gap-2">
        <div class="flex items-center justify-between">
          <h2 class="text-xs font-semibold text-text-primary">
            {t('studio.batchPreviewTitle', locale)}
          </h2>
          {parsed.items.length > 0 && (
            <span class="text-[11px] font-mono tabular-nums text-text-muted">
              {visibleItems.length}/{parsed.items.length}
            </span>
          )}
        </div>

        {parsed.items.length === 0 ? (
          <div class="p-6 text-center text-xs text-text-muted bg-surface border border-dashed border-border rounded-[8px]">
            {t('studio.batchEmpty', locale)}
          </div>
        ) : (
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {visibleItems.map((item) => (
              <BatchPreviewCard key={`${item.filename}:${item.content}`} item={item} style={style} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
