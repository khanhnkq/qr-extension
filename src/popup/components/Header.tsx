import { IconArrowsMaximize, IconQrcode, IconSettings } from '@tabler/icons-preact';
import type { SupportedLocale } from '../../core/i18n';
import { t } from '../../core/i18n';

export interface HeaderProps {
  locale: SupportedLocale;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  onOpenStudio: () => void;
}

/**
 * Compact 384px popup top bar with brand mark, Studio launcher, and Settings toggle.
 */
export default function Header({
  locale,
  settingsOpen,
  onToggleSettings,
  onOpenStudio,
}: HeaderProps) {
  return (
    <header class="flex items-center justify-between h-11 px-3 bg-surface-muted border-b border-border">
      <div class="flex items-center gap-2">
        <span class="inline-flex items-center justify-center w-6 h-6 rounded-[6px] bg-accent-subtle text-accent border border-accent/20">
          <IconQrcode size={15} strokeWidth={1.75} />
        </span>
        <span class="text-sm font-semibold tracking-tight text-text-primary">
          {t('app.name', locale)}
        </span>
      </div>

      <div class="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenStudio}
          aria-label={t('nav.studio', locale)}
          title={t('nav.studio', locale)}
          class="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-subtle cursor-pointer"
        >
          <IconArrowsMaximize size={13} strokeWidth={1.75} />
          <span>{t('nav.studio', locale)}</span>
        </button>

        <button
          type="button"
          onClick={onToggleSettings}
          aria-label={t('nav.settings', locale)}
          aria-expanded={settingsOpen}
          title={t('nav.settings', locale)}
          class={`h-7 w-7 inline-flex items-center justify-center rounded-[6px] border cursor-pointer ${
            settingsOpen
              ? 'border-accent bg-accent-subtle text-accent'
              : 'border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-subtle'
          }`}
        >
          <IconSettings size={15} strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}
