import { IconX } from '@tabler/icons-preact';
import { useId } from 'preact/hooks';
import type { SupportedLocale } from '../../core/i18n';
import { t } from '../../core/i18n';
import type { ExtensionSettings, QrErrorCorrection } from '../../core/types';

export interface SettingsDrawerProps {
  open: boolean;
  settings: ExtensionSettings;
  locale: SupportedLocale;
  onChange: (patch: Partial<ExtensionSettings>) => void;
  onClose: () => void;
}

const LABEL_CLASS = 'block text-[11px] font-medium text-text-secondary mb-1';
const SELECT_CLASS =
  'w-full h-8 px-2 text-xs bg-surface border border-border rounded-[6px] text-text-primary focus:border-accent';

/**
 * Inline settings panel for locale and default QR export preferences.
 */
export default function SettingsDrawer({
  open,
  settings,
  locale,
  onChange,
  onClose,
}: SettingsDrawerProps) {
  const id = useId();

  if (!open) {
    return null;
  }

  return (
    <section
      aria-label={t('settings.title', locale)}
      class="p-3 bg-surface-muted border-b border-border flex flex-col gap-2.5"
    >
      <div class="flex items-center justify-between">
        <h2 class="text-xs font-semibold text-text-primary">{t('settings.title', locale)}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('nav.close', locale)}
          class="h-6 w-6 inline-flex items-center justify-center rounded-[6px] border border-border bg-surface text-text-secondary hover:text-text-primary cursor-pointer"
        >
          <IconX size={13} strokeWidth={1.75} />
        </button>
      </div>

      <div class="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${id}-locale`} class={LABEL_CLASS}>
            {t('settings.locale', locale)}
          </label>
          <select
            id={`${id}-locale`}
            value={settings.locale}
            onChange={(e) =>
              onChange({ locale: e.currentTarget.value as ExtensionSettings['locale'] })
            }
            class={SELECT_CLASS}
          >
            <option value="auto">{t('settings.localeAuto', locale)}</option>
            <option value="vi">{t('settings.localeVi', locale)}</option>
            <option value="en">{t('settings.localeEn', locale)}</option>
          </select>
        </div>

        <div>
          <label htmlFor={`${id}-format`} class={LABEL_CLASS}>
            {t('settings.defaultFormat', locale)}
          </label>
          <select
            id={`${id}-format`}
            value={settings.defaultExportFormat}
            onChange={(e) =>
              onChange({
                defaultExportFormat: e.currentTarget.value as ExtensionSettings['defaultExportFormat'],
              })
            }
            class={SELECT_CLASS}
          >
            <option value="png">PNG</option>
            <option value="svg">SVG</option>
          </select>
        </div>

        <div>
          <label htmlFor={`${id}-size`} class={LABEL_CLASS}>
            {t('settings.defaultSize', locale)}
          </label>
          <select
            id={`${id}-size`}
            value={settings.defaultExportSize}
            onChange={(e) =>
              onChange({
                defaultExportSize: Number(
                  e.currentTarget.value,
                ) as ExtensionSettings['defaultExportSize'],
              })
            }
            class={`${SELECT_CLASS} font-mono tabular-nums`}
          >
            <option value={256}>256px</option>
            <option value={512}>512px</option>
            <option value={1024}>1024px</option>
            <option value={2048}>2048px</option>
          </select>
        </div>

        <div>
          <label htmlFor={`${id}-ecc`} class={LABEL_CLASS}>
            {t('settings.defaultEcc', locale)}
          </label>
          <select
            id={`${id}-ecc`}
            value={settings.defaultEcc}
            onChange={(e) =>
              onChange({ defaultEcc: e.currentTarget.value as QrErrorCorrection })
            }
            class={`${SELECT_CLASS} font-mono`}
          >
            <option value="L">L (7%)</option>
            <option value="M">M (15%)</option>
            <option value="Q">Q (25%)</option>
            <option value="H">H (30%)</option>
          </select>
        </div>
      </div>
    </section>
  );
}
