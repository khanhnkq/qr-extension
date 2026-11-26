import {
  IconArrowBackUp,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconPin,
  IconSearch,
  IconTrash,
} from '@tabler/icons-preact';
import { useCallback, useEffect, useId, useMemo, useState } from 'preact/hooks';
import type { MessageKey, SupportedLocale } from '../../core/i18n';
import { t } from '../../core/i18n';
import {
  clearUnpinnedHistory,
  deleteHistoryEntry,
  listHistory,
  togglePinHistory,
} from '../../core/storage';
import type { HistoryEntry } from '../../core/types';
import { isSafeOpenableUrl, normalizeHttpUrl } from '../../core/url-safety';

type HistoryFilter = 'all' | 'pinned' | 'created' | 'scanned';

export interface HistoryTabProps {
  locale: SupportedLocale;
  isActive?: boolean;
  refreshToken?: number;
  onRestoreEntry: (entry: HistoryEntry) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: HistoryFilter; labelKey: MessageKey }> = [
  { id: 'all', labelKey: 'history.filterAll' },
  { id: 'pinned', labelKey: 'history.filterPinned' },
  { id: 'created', labelKey: 'history.filterCreated' },
  { id: 'scanned', labelKey: 'history.filterScanned' },
];

function formatTimestamp(ts: number, locale: SupportedLocale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toISOString().slice(0, 16);
  }
}

/**
 * Popup History tab with search, kind/pinned filters, pin toggle, safe link launch, and Create restore.
 */
export default function HistoryTab({
  locale,
  isActive = true,
  refreshToken = 0,
  onRestoreEntry,
}: HistoryTabProps) {
  const searchId = useId();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const reloadHistory = useCallback(async () => {
    const items = await listHistory();
    setEntries(items);
  }, []);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    void reloadHistory();
  }, [isActive, refreshToken, reloadHistory]);

  const filteredEntries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter === 'pinned' && !entry.pinned) return false;
      if (filter === 'created' && entry.kind !== 'created') return false;
      if (filter === 'scanned' && entry.kind !== 'scanned') return false;
      if (!needle) return true;
      return (
        entry.label.toLowerCase().includes(needle) ||
        entry.content.toLowerCase().includes(needle)
      );
    });
  }, [entries, filter, query]);

  const hasUnpinned = useMemo(() => entries.some((entry) => !entry.pinned), [entries]);

  const handleTogglePin = async (id: string) => {
    const updated = await togglePinHistory(id);
    setEntries(updated);
  };

  const handleDelete = async (id: string) => {
    const updated = await deleteHistoryEntry(id);
    setEntries(updated);
  };

  const handleClearUnpinned = async () => {
    const updated = await clearUnpinnedHistory();
    setEntries(updated);
  };

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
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

  return (
    <div class="p-3 flex flex-col gap-3">
      <div class="flex flex-col gap-2">
        <div>
          <label htmlFor={searchId} class="block text-[11px] font-medium text-text-secondary mb-1">
            {t('history.searchLabel', locale)}
          </label>
          <div class="relative">
            <IconSearch
              size={14}
              strokeWidth={1.75}
              class="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
            />
            <input
              id={searchId}
              type="search"
              value={query}
              onInput={(e) => setQuery(e.currentTarget.value)}
              placeholder={t('history.searchPlaceholder', locale)}
              class="w-full h-8 pl-8 pr-2.5 text-xs bg-surface border border-border rounded-[6px] text-text-primary placeholder:text-text-muted focus:border-accent"
            />
          </div>
        </div>

        <div class="flex items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1">
            {FILTER_OPTIONS.map(({ id, labelKey }) => {
              const active = filter === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(id)}
                  class={`h-7 px-2 text-[11px] font-medium rounded-[6px] border cursor-pointer ${
                    active
                      ? 'border-accent bg-accent-subtle text-accent'
                      : 'border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-muted'
                  }`}
                >
                  {t(labelKey, locale)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!hasUnpinned}
            onClick={() => void handleClearUnpinned()}
            class="h-7 px-2 shrink-0 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-secondary hover:text-danger hover:border-danger/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {t('action.clearUnpinned', locale)}
          </button>
        </div>
      </div>

      {filteredEntries.length === 0 ? (
        <div class="p-6 text-center text-xs text-text-muted bg-surface-muted border border-border rounded-[8px]">
          {t('history.empty', locale)}
        </div>
      ) : (
        <div class="flex flex-col gap-2">
          {filteredEntries.map((entry) => {
            const safeHref = isSafeOpenableUrl(entry.content)
              ? normalizeHttpUrl(entry.content)
              : null;

            return (
              <article
                key={entry.id}
                class="p-2.5 bg-surface border border-border rounded-[8px] flex flex-col gap-1.5"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1.5 min-w-0">
                    <span class="px-1.5 py-0.5 text-[10px] font-medium rounded-[4px] bg-surface-subtle text-text-secondary border border-border shrink-0">
                      {t(
                        entry.kind === 'created' ? 'history.kindCreated' : 'history.kindScanned',
                        locale,
                      )}
                    </span>
                    <span class="text-[11px] font-mono tabular-nums text-text-muted truncate">
                      {formatTimestamp(entry.createdAt, locale)}
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-pressed={entry.pinned}
                    aria-label={t(entry.pinned ? 'action.unpin' : 'action.pin', locale)}
                    title={t(entry.pinned ? 'action.unpin' : 'action.pin', locale)}
                    onClick={() => void handleTogglePin(entry.id)}
                    class={`h-6 w-6 inline-flex items-center justify-center rounded-[6px] border cursor-pointer ${
                      entry.pinned
                        ? 'border-accent bg-accent-subtle text-accent'
                        : 'border-border bg-surface text-text-muted hover:text-text-primary'
                    }`}
                  >
                    <IconPin size={13} strokeWidth={1.75} />
                  </button>
                </div>

                <div class="text-xs font-medium text-text-primary truncate">{entry.label}</div>

                {entry.content !== entry.label && (
                  <p class="text-[11px] font-mono text-text-secondary break-all line-clamp-2">
                    {entry.content}
                  </p>
                )}

                <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onRestoreEntry(entry)}
                    class="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted cursor-pointer"
                  >
                    <IconArrowBackUp size={13} strokeWidth={1.75} />
                    <span>{t('action.restore', locale)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopy(entry.id, entry.content)}
                    class="h-7 px-2 inline-flex items-center gap-1 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted cursor-pointer"
                  >
                    {copiedId === entry.id ? (
                      <IconCheck size={13} strokeWidth={1.75} class="text-accent" />
                    ) : (
                      <IconCopy size={13} strokeWidth={1.75} />
                    )}
                    <span>
                      {copiedId === entry.id ? t('action.copied', locale) : t('action.copyText', locale)}
                    </span>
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

                  <button
                    type="button"
                    aria-label={t('action.delete', locale)}
                    title={t('action.delete', locale)}
                    onClick={() => void handleDelete(entry.id)}
                    class="h-7 w-7 ml-auto inline-flex items-center justify-center rounded-[6px] border border-border bg-surface text-text-muted hover:text-danger hover:border-danger/40 cursor-pointer"
                  >
                    <IconTrash size={13} strokeWidth={1.75} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
