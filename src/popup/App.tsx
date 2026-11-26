import { IconHistory, IconPlus, IconScan } from '@tabler/icons-preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { resolveLocale, t } from '../core/i18n';
import { DEFAULT_SETTINGS, getSettings, saveSettings } from '../core/storage';
import type { ExtensionSettings, HistoryEntry } from '../core/types';
import CreateTab from './components/CreateTab';
import Header from './components/Header';
import HistoryTab from './components/HistoryTab';
import ScanTab, { type ActiveTabSummary } from './components/ScanTab';
import SettingsDrawer from './components/SettingsDrawer';

type PopupTab = 'create' | 'scan' | 'history';

function isHttpUrl(url?: string): boolean {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

/**
 * Root 384px Chrome extension popup shell managing Create, Scan, and History tabs.
 */
export default function App() {
  const [activeTab, setActiveTab] = useState<PopupTab>('create');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [initialUrl, setInitialUrl] = useState('');
  const [initialFaviconUrl, setInitialFaviconUrl] = useState<string | undefined>(undefined);
  const [currentTab, setCurrentTab] = useState<ActiveTabSummary | null>(null);
  const [restoreEntry, setRestoreEntry] = useState<HistoryEntry | null>(null);
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);

  const uiLanguage =
    typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
      ? chrome.i18n.getUILanguage()
      : undefined;
  const locale = resolveLocale(settings.locale, uiLanguage);

  useEffect(() => {
    let mounted = true;

    const loadInitialState = async () => {
      try {
        const stored = await getSettings();
        if (mounted) {
          setSettings(stored);
        }
      } catch {
        // Keep DEFAULT_SETTINGS on storage failure
      }

      if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
        try {
          const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
          const active = tabs[0];
          if (mounted) {
            setCurrentTab({ id: active?.id, url: active?.url ?? '' });
            if (active) {
              if (isHttpUrl(active.url)) {
                setInitialUrl(active.url ?? '');
              }
              if (active.favIconUrl) {
                setInitialFaviconUrl(active.favIconUrl);
              }
            }
          }
        } catch {
          if (mounted) {
            setCurrentTab({ url: '' });
          }
        }
      } else if (mounted) {
        setCurrentTab({ url: '' });
      }
    };

    void loadInitialState();
    return () => {
      mounted = false;
    };
  }, []);

  const handleSettingsChange = async (patch: Partial<ExtensionSettings>) => {
    const updated = await saveSettings(patch);
    setSettings(updated);
  };

  const handleOpenStudio = () => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create && chrome.runtime?.getURL) {
      void chrome.tabs.create({ url: chrome.runtime.getURL('src/studio/studio.html') });
    }
  };

  const bumpHistoryRefresh = useCallback(() => {
    setHistoryRefreshToken((token) => token + 1);
  }, []);

  const handleRestoreEntry = useCallback((entry: HistoryEntry) => {
    setRestoreEntry({ ...entry });
    setActiveTab('create');
  }, []);

  const handleRecreateQr = useCallback((content: string) => {
    setRestoreEntry({
      id: `scan-${Date.now()}`,
      kind: 'scanned',
      content,
      label: content.slice(0, 60),
      createdAt: Date.now(),
      pinned: false,
    });
    setActiveTab('create');
  }, []);

  const tabs: ReadonlyArray<{ id: PopupTab; label: string; Icon: typeof IconPlus }> = [
    { id: 'create', label: t('nav.create', locale), Icon: IconPlus },
    { id: 'scan', label: t('nav.scan', locale), Icon: IconScan },
    { id: 'history', label: t('nav.history', locale), Icon: IconHistory },
  ];

  return (
    <div class="w-[384px] min-h-[480px] bg-surface text-text-primary flex flex-col">
      <Header
        locale={locale}
        settingsOpen={settingsOpen}
        onToggleSettings={() => setSettingsOpen((prev) => !prev)}
        onOpenStudio={handleOpenStudio}
      />

      <SettingsDrawer
        open={settingsOpen}
        settings={settings}
        locale={locale}
        onChange={(patch) => {
          void handleSettingsChange(patch);
        }}
        onClose={() => setSettingsOpen(false)}
      />

      <nav
        aria-label="Popup sections"
        class="grid grid-cols-3 border-b border-border bg-surface"
      >
        {tabs.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
              class={`h-9 flex items-center justify-center gap-1.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                active
                  ? 'border-accent text-accent bg-accent-subtle/40'
                  : 'border-transparent text-text-secondary hover:text-text-primary hover:bg-surface-muted'
              }`}
            >
              <Icon size={14} strokeWidth={1.75} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      <main class="flex-1 overflow-y-auto">
        <div class={activeTab === 'create' ? '' : 'hidden'}>
          <CreateTab
            initialUrl={initialUrl}
            initialFaviconUrl={initialFaviconUrl}
            restoreEntry={restoreEntry}
            settings={settings}
            locale={locale}
            onSavedHistory={() => {
              setRestoreEntry(null);
              bumpHistoryRefresh();
            }}
          />
        </div>

        <div class={activeTab === 'scan' ? '' : 'hidden'}>
          <ScanTab
            activeTab={currentTab}
            isActive={activeTab === 'scan'}
            locale={locale}
            onRecreateQr={handleRecreateQr}
            onHistoryUpdated={bumpHistoryRefresh}
          />
        </div>

        <div class={activeTab === 'history' ? '' : 'hidden'}>
          <HistoryTab
            locale={locale}
            isActive={activeTab === 'history'}
            refreshToken={historyRefreshToken}
            onRestoreEntry={handleRestoreEntry}
          />
        </div>
      </main>
    </div>
  );
}
