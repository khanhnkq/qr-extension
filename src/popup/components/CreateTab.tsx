import { IconChevronDown, IconChevronUp } from '@tabler/icons-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import QrPreviewCard from '../../components/QrPreviewCard';
import StyleCustomizer from '../../components/StyleCustomizer';
import TemplateForm, { createDefaultForm } from '../../components/TemplateForm';
import type { SupportedLocale } from '../../core/i18n';
import { t } from '../../core/i18n';
import { DEFAULT_QR_STYLE, normalizeStyleForQr } from '../../core/qr-encoder';
import { sanitizeQrStyle } from '../../core/qr-style';
import { addHistoryEntry } from '../../core/storage';
import { buildTemplatePayload } from '../../core/templates';
import { isSafeOpenableUrl } from '../../core/url-safety';
import type {
  ExtensionSettings,
  HistoryEntry,
  QrStyleConfig,
  TemplateFormState,
} from '../../core/types';

export interface CreateTabProps {
  initialUrl: string;
  initialFaviconUrl?: string;
  restoreEntry?: HistoryEntry | null;
  settings: ExtensionSettings;
  locale: SupportedLocale;
  onSavedHistory: () => void;
}

function deriveHistoryLabel(form: TemplateFormState, payload: string): string {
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
 * Popup Create QR tab composing template form, live SVG preview, and collapsible style customizer.
 */
export default function CreateTab({
  initialUrl,
  initialFaviconUrl,
  restoreEntry,
  settings,
  locale,
  onSavedHistory,
}: CreateTabProps) {
  const userEditedRef = useRef(false);
  const [form, setForm] = useState<TemplateFormState>(() =>
    createDefaultForm('url', initialUrl),
  );
  const [style, setStyle] = useState<QrStyleConfig>(() => ({
    ...DEFAULT_QR_STYLE,
    errorCorrectionLevel: settings.defaultEcc,
  }));
  const [customizerOpen, setCustomizerOpen] = useState(false);

  useEffect(() => {
    if (!userEditedRef.current && initialUrl && form.kind === 'url' && form.url === '') {
      setForm({ kind: 'url', url: initialUrl });
    }
  }, [initialUrl, form]);

  useEffect(() => {
    if (!restoreEntry) return;
    userEditedRef.current = true;
    const isUrlRestore =
      restoreEntry.templateKind === 'url' ||
      (restoreEntry.templateKind === undefined && isSafeOpenableUrl(restoreEntry.content));
    if (isUrlRestore) {
      setForm({ kind: 'url', url: restoreEntry.content });
    } else {
      setForm({ kind: 'text', text: restoreEntry.content });
    }
    if (restoreEntry.style && typeof restoreEntry.style === 'object') {
      setStyle(normalizeStyleForQr(sanitizeQrStyle(restoreEntry.style)));
    }
  }, [restoreEntry]);

  useEffect(() => {
    setStyle((prev) =>
      prev.logoDataUrl.trim().length > 0
        ? prev
        : { ...prev, errorCorrectionLevel: settings.defaultEcc },
    );
  }, [settings.defaultEcc]);

  const { payload, error } = useMemo(() => buildTemplatePayload(form), [form]);

  const handleFormChange = (next: TemplateFormState) => {
    userEditedRef.current = true;
    setForm(next);
  };

  const handleSaveHistory = async () => {
    if (!payload || error) return;
    await addHistoryEntry({
      kind: 'created',
      content: payload,
      label: deriveHistoryLabel(form, payload),
      templateKind: form.kind,
      style: normalizeStyleForQr(style),
    });
    onSavedHistory();
  };

  return (
    <div class="p-3 flex flex-col gap-3">
      <TemplateForm form={form} onChange={handleFormChange} locale={locale} compact />

      <QrPreviewCard
        payload={payload}
        style={style}
        error={error}
        defaultSize={settings.defaultExportSize}
        locale={locale}
        onSaveHistory={handleSaveHistory}
      />

      <div class="border border-border rounded-[8px] bg-surface">
        <button
          type="button"
          aria-expanded={customizerOpen}
          onClick={() => setCustomizerOpen((open) => !open)}
          class="w-full h-9 px-3 flex items-center justify-between text-xs font-medium text-text-primary hover:bg-surface-muted rounded-[8px] cursor-pointer"
        >
          <span>{t('style.sectionTitle', locale)}</span>
          {customizerOpen ? (
            <IconChevronUp size={15} strokeWidth={1.75} class="text-text-secondary" />
          ) : (
            <IconChevronDown size={15} strokeWidth={1.75} class="text-text-secondary" />
          )}
        </button>

        {customizerOpen && (
          <div class="px-3 pb-3">
            <StyleCustomizer
              style={style}
              pageFaviconUrl={initialFaviconUrl}
              onChange={setStyle}
              locale={locale}
            />
          </div>
        )}
      </div>
    </div>
  );
}
