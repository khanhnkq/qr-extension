import { IconGridDots, IconLayersIntersect, IconQrcode } from '@tabler/icons-preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import QrPreviewCard from '../components/QrPreviewCard';
import StyleCustomizer from '../components/StyleCustomizer';
import TemplateForm, { createDefaultForm } from '../components/TemplateForm';
import { resolveLocale, t } from '../core/i18n';
import { DEFAULT_QR_STYLE, normalizeStyleForQr } from '../core/qr-encoder';
import { addHistoryEntry, DEFAULT_SETTINGS, getSettings } from '../core/storage';
import { buildTemplatePayload } from '../core/templates';
import type { ExtensionSettings, QrStyleConfig, TemplateFormState } from '../core/types';
import { isSafeOpenableUrl } from '../core/url-safety';
import BatchPanel from './BatchPanel';

type StudioMode = 'single' | 'batch';

const STUDIO_DRAFT_KEY = 'studioDraftContent';

function createFormFromDraft(draft: string): TemplateFormState {
  const trimmed = draft.trim();
  if (isSafeOpenableUrl(trimmed)) {
    return { kind: 'url', url: trimmed };
  }
  return { kind: 'text', text: draft };
}

function deriveStudioLabel(form: TemplateFormState, payload: string): string {
  switch (form.kind) {
    case 'url':
      return form.url.trim() || payload;
    case 'wifi':
      return form.ssid.trim() || payload;
    case 'vcard':
      return form.fullName.trim() || payload;
    case 'email':
      return form.to.trim() || payload;
    case 'sms':
      return form.phone.trim() || payload;
    case 'vietqr':
      return form.accountNumber.trim() || payload;
    case 'text':
      return payload.slice(0, 60);
  }
}

/**
 * Full-page Studio workspace supporting single-QR design and batch ZIP generation.
 */
export default function StudioApp() {
  const [mode, setMode] = useState<StudioMode>('single');
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [form, setForm] = useState<TemplateFormState>(() => createDefaultForm('url', ''));
  const [style, setStyle] = useState<QrStyleConfig>(() => ({
    ...DEFAULT_QR_STYLE,
    errorCorrectionLevel: DEFAULT_SETTINGS.defaultEcc,
  }));

  const uiLanguage =
    typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
      ? chrome.i18n.getUILanguage()
      : undefined;
  const locale = resolveLocale(settings.locale, uiLanguage);

  useEffect(() => {
    let mounted = true;

    const initStudio = async () => {
      try {
        const loadedSettings = await getSettings();
        if (mounted) {
          setSettings(loadedSettings);
          setStyle((prev) =>
            prev.logoDataUrl.trim().length > 0
              ? prev
              : { ...prev, errorCorrectionLevel: loadedSettings.defaultEcc },
          );
        }
      } catch {
        // Retain default settings if storage is unavailable
      }

      if (typeof chrome !== 'undefined' && chrome.storage?.session?.get) {
        try {
          const data = await chrome.storage.session.get(STUDIO_DRAFT_KEY);
          const draft = data[STUDIO_DRAFT_KEY];
          if (typeof draft === 'string' && draft.trim().length > 0) {
            if (typeof chrome.storage.session.remove === 'function') {
              await chrome.storage.session.remove(STUDIO_DRAFT_KEY);
            }
            if (mounted) {
              setForm(createFormFromDraft(draft));
            }
          }
        } catch {
          // Ignore session draft read errors
        }
      }
    };

    void initStudio();
    return () => {
      mounted = false;
    };
  }, []);

  const { payload, error } = useMemo(() => buildTemplatePayload(form), [form]);

  const handleSaveSingleHistory = async () => {
    if (!payload || error) return;
    await addHistoryEntry({
      kind: 'created',
      content: payload,
      label: deriveStudioLabel(form, payload),
      templateKind: form.kind,
      style: normalizeStyleForQr(style),
    });
  };

  return (
    <div class="min-h-screen bg-surface-muted text-text-primary flex flex-col">
      <header class="bg-surface border-b border-border">
        <div class="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div class="flex items-center gap-2.5">
            <span class="inline-flex items-center justify-center w-7 h-7 rounded-[6px] bg-accent-subtle text-accent border border-accent/20">
              <IconQrcode size={16} strokeWidth={1.75} />
            </span>
            <h1 class="text-sm font-semibold tracking-tight text-text-primary">
              {t('app.name', locale)}
            </h1>
          </div>

          <div
            role="tablist"
            aria-label={t('nav.studio', locale)}
            class="inline-flex p-0.5 rounded-[6px] bg-surface-muted border border-border gap-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'single'}
              onClick={() => setMode('single')}
              class={`h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-[6px] cursor-pointer transition-colors ${
                mode === 'single'
                  ? 'bg-surface text-accent border border-border'
                  : 'text-text-secondary hover:text-text-primary border border-transparent'
              }`}
            >
              <IconLayersIntersect size={14} strokeWidth={1.75} />
              <span>{t('studio.singleTab', locale)}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === 'batch'}
              onClick={() => setMode('batch')}
              class={`h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-[6px] cursor-pointer transition-colors ${
                mode === 'batch'
                  ? 'bg-surface text-accent border border-border'
                  : 'text-text-secondary hover:text-text-primary border border-transparent'
              }`}
            >
              <IconGridDots size={14} strokeWidth={1.75} />
              <span>{t('studio.batchTab', locale)}</span>
            </button>
          </div>
        </div>
      </header>

      <main class="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        {mode === 'single' ? (
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div class="lg:col-span-7 p-4 bg-surface border border-border rounded-[8px] flex flex-col gap-4">
              <TemplateForm form={form} onChange={setForm} locale={locale} />
              <StyleCustomizer style={style} onChange={setStyle} locale={locale} />
            </div>

            <div class="lg:col-span-5 lg:sticky lg:top-6">
              <QrPreviewCard
                payload={payload}
                style={style}
                error={error}
                defaultSize={settings.defaultExportSize}
                locale={locale}
                previewSize={260}
                onSaveHistory={handleSaveSingleHistory}
              />
            </div>
          </div>
        ) : (
          <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div class="lg:col-span-8">
              <BatchPanel
                style={style}
                defaultFormat={settings.defaultExportFormat}
                defaultSize={settings.defaultExportSize}
                locale={locale}
              />
            </div>

            <aside class="lg:col-span-4 p-4 bg-surface border border-border rounded-[8px] flex flex-col gap-3">
              <h2 class="text-xs font-semibold text-text-primary">
                {t('style.sectionTitle', locale)}
              </h2>
              <StyleCustomizer style={style} onChange={setStyle} locale={locale} />
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
