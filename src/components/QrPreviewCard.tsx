import { IconCheck, IconCopy, IconDeviceFloppy, IconDownload } from '@tabler/icons-preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { SupportedLocale } from '../core/i18n';
import { t } from '../core/i18n';
import { createQrInstance, renderQrBlob } from '../core/qr-encoder';
import type { QrStyleConfig } from '../core/types';

export interface QrPreviewCardProps {
  payload: string;
  style: QrStyleConfig;
  error?: string;
  defaultSize: number;
  locale: SupportedLocale;
  onSaveHistory?: () => Promise<void> | void;
  previewSize?: number;
}

const EXPORT_SIZES = [256, 512, 1024, 2048] as const;

function triggerBlobDownload(blob: Blob, filename: string): void {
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

function formatActionError(err: unknown, locale: SupportedLocale): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }
  return t('action.exportFailed', locale);
}

/**
 * Shared live QR SVG preview card with PNG copy, PNG/SVG download, and history save actions.
 */
export default function QrPreviewCard({
  payload,
  style,
  error,
  defaultSize,
  locale,
  onSaveHistory,
  previewSize = 192,
}: QrPreviewCardProps) {
  const sizeSelectId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [exportSize, setExportSize] = useState<number>(defaultSize);
  const [busyAction, setBusyAction] = useState<'copy' | 'png' | 'svg' | 'save' | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setExportSize(defaultSize);
  }, [defaultSize]);

  useEffect(() => {
    setActionError(null);
  }, [payload, error]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.replaceChildren();
    if (!payload || error) {
      return;
    }

    const qr = createQrInstance(payload, style, previewSize, 'svg');
    qr.append(container);

    return () => {
      container.replaceChildren();
    };
  }, [payload, style, error, previewSize]);

  const canExport = payload.trim().length > 0 && !error;

  const handleCopyPng = async () => {
    if (!canExport || busyAction) return;
    setBusyAction('copy');
    setActionError(null);
    try {
      const blob = await renderQrBlob(payload, style, 'png', exportSize);
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard?.write ||
        typeof ClipboardItem === 'undefined'
      ) {
        throw new Error(t('action.clipboardUnsupported', locale));
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedFeedback(true);
      setTimeout(() => setCopiedFeedback(false), 1500);
    } catch (err) {
      setActionError(formatActionError(err, locale));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = async (format: 'png' | 'svg') => {
    if (!canExport || busyAction) return;
    setBusyAction(format);
    setActionError(null);
    try {
      const blob = await renderQrBlob(payload, style, format, exportSize);
      triggerBlobDownload(blob, `qr-code-${exportSize}.${format}`);
    } catch (err) {
      setActionError(formatActionError(err, locale));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSave = async () => {
    if (!canExport || !onSaveHistory || busyAction) return;
    setBusyAction('save');
    setActionError(null);
    try {
      await onSaveHistory();
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 1500);
    } catch (err) {
      setActionError(formatActionError(err, locale));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div class="flex flex-col gap-2.5 p-3 bg-surface border border-border rounded-[8px]">
      <div class="flex items-center justify-center p-3 bg-surface-muted border border-border rounded-[6px]">
        {canExport ? (
          <div
            ref={containerRef}
            data-testid="qr-preview-canvas"
            class="flex items-center justify-center bg-white rounded-[6px] overflow-hidden"
            style={{ width: `${previewSize}px`, height: `${previewSize}px` }}
          />
        ) : (
          <div
            class="flex items-center justify-center text-center px-3 text-xs text-text-muted bg-surface border border-dashed border-border rounded-[6px]"
            style={{ width: `${previewSize}px`, height: `${previewSize}px` }}
          >
            {error ?? t('preview.emptyPrompt', locale)}
          </div>
        )}
      </div>

      <div class="flex flex-wrap items-end gap-1.5">
        <div class="flex flex-col gap-1 w-20 shrink-0">
          <label htmlFor={sizeSelectId} class="block text-[10px] font-medium text-text-secondary">
            {t('style.exportSize', locale)}
          </label>
          <select
            id={sizeSelectId}
            value={exportSize}
            onChange={(e) => setExportSize(Number(e.currentTarget.value))}
            class="h-8 px-1.5 text-[11px] font-mono tabular-nums bg-surface border border-border rounded-[6px] text-text-primary focus:border-accent"
          >
            {EXPORT_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}px
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={!canExport || busyAction !== null}
          onClick={handleCopyPng}
          class="flex-1 h-8 px-2 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded-[6px] bg-accent text-white hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {copiedFeedback ? (
            <IconCheck size={14} strokeWidth={1.75} />
          ) : (
            <IconCopy size={14} strokeWidth={1.75} />
          )}
          {copiedFeedback ? t('action.copied', locale) : t('action.copyImage', locale)}
        </button>

        <button
          type="button"
          disabled={!canExport || busyAction !== null}
          onClick={() => handleDownload('png')}
          class="h-8 px-2 inline-flex items-center justify-center gap-1 text-[11px] font-mono font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <IconDownload size={13} strokeWidth={1.75} />
          PNG
        </button>

        <button
          type="button"
          disabled={!canExport || busyAction !== null}
          onClick={() => handleDownload('svg')}
          class="h-8 px-2 inline-flex items-center justify-center gap-1 text-[11px] font-mono font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          <IconDownload size={13} strokeWidth={1.75} />
          SVG
        </button>

        {onSaveHistory && (
          <button
            type="button"
            disabled={!canExport || busyAction !== null}
            onClick={handleSave}
            class="h-8 px-2 inline-flex items-center justify-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {savedFeedback ? (
              <IconCheck size={13} strokeWidth={1.75} class="text-accent" />
            ) : (
              <IconDeviceFloppy size={13} strokeWidth={1.75} />
            )}
            {savedFeedback ? t('action.saved', locale) : t('action.saveHistory', locale)}
          </button>
        )}
      </div>

      {actionError && (
        <div
          role="alert"
          class="px-2.5 py-1.5 text-[11px] text-danger bg-danger-bg border border-danger/30 rounded-[6px]"
        >
          {actionError}
        </div>
      )}
    </div>
  );
}
