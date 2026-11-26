import { beforeEach, describe, expect, test, vi } from 'vitest';
import { DEFAULT_QR_STYLE, normalizeStyleForQr } from '../../src/core/qr-encoder';
import {
  MAX_UNPINNED_HISTORY,
  addHistoryEntry,
  clearUnpinnedHistory,
  deleteHistoryEntry,
  getSettings,
  listHistory,
  saveSettings,
  togglePinHistory,
} from '../../src/core/storage';

function installMockChromeStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  (globalThis as { chrome?: unknown }).chrome = {
    storage: {
      local: {
        get: vi.fn(async (keys?: string | string[]) => {
          if (!keys) {
            return { ...store };
          }
          const keyList = Array.isArray(keys) ? keys : [keys];
          const result: Record<string, unknown> = {};
          for (const key of keyList) {
            if (key in store) {
              result[key] = store[key];
            }
          }
          return result;
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items);
        }),
      },
    },
  };
  return store;
}

describe('storage', () => {
  beforeEach(() => {
    installMockChromeStorage();
    vi.restoreAllMocks();
  });

  test('evicts oldest unpinned entries beyond 100 while preserving all pinned entries', async () => {
    const nowSpy = vi.spyOn(Date, 'now');
    let time = 1_000_000;

    nowSpy.mockImplementation(() => {
      time += 10_000;
      return time;
    });

    await addHistoryEntry({ kind: 'created', content: 'pinned-1', label: 'Pinned 1' });
    await addHistoryEntry({ kind: 'created', content: 'pinned-2', label: 'Pinned 2' });
    const initial = await listHistory();
    await togglePinHistory(initial[0]!.id);
    await togglePinHistory(initial[1]!.id);

    for (let i = 0; i < 105; i += 1) {
      await addHistoryEntry({
        kind: 'scanned',
        content: `https://example.com/item-${i}`,
        label: `Item ${i}`,
      });
    }

    const entries = await listHistory();
    const pinned = entries.filter((item) => item.pinned);
    const unpinned = entries.filter((item) => !item.pinned);

    expect(pinned.map((item) => item.content).sort()).toEqual(['pinned-1', 'pinned-2']);
    expect(unpinned).toHaveLength(MAX_UNPINNED_HISTORY);
    expect(unpinned[0]?.content).toBe('https://example.com/item-104');
    expect(unpinned[unpinned.length - 1]?.content).toBe('https://example.com/item-5');
  });

  test('deduplicates recent identical (kind, content) entries within 3 seconds while preserving pin', async () => {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValue(10_000);
    await addHistoryEntry({ kind: 'created', content: 'https://a.com', label: 'A1' });
    const first = (await listHistory())[0]!;
    await togglePinHistory(first.id);

    nowSpy.mockReturnValue(12_000);
    await addHistoryEntry({ kind: 'created', content: 'https://a.com', label: 'A2' });
    await addHistoryEntry({ kind: 'scanned', content: 'https://a.com', label: 'A-scanned' });

    const entries = await listHistory();
    expect(entries).toHaveLength(2);
    const createdItem = entries.find((item) => item.kind === 'created');
    expect(createdItem?.label).toBe('A2');
    expect(createdItem?.pinned).toBe(true);
    expect(createdItem?.createdAt).toBe(12_000);
  });

  test('supports deleteHistoryEntry and clearUnpinnedHistory', async () => {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(5000).mockReturnValueOnce(9000);

    await addHistoryEntry({ kind: 'created', content: 'one', label: 'One' });
    await addHistoryEntry({ kind: 'created', content: 'two', label: 'Two' });
    await addHistoryEntry({ kind: 'scanned', content: 'three', label: 'Three' });

    const all = await listHistory();
    await togglePinHistory(all[0]!.id);
    await deleteHistoryEntry(all[2]!.id);

    const remainingAfterDelete = await listHistory();
    expect(remainingAfterDelete).toHaveLength(2);

    const remainingAfterClear = await clearUnpinnedHistory();
    expect(remainingAfterClear).toHaveLength(1);
    expect(remainingAfterClear[0]?.pinned).toBe(true);
  });

  test('recovers safely from corrupt non-array history and corrupt settings in storage', async () => {
    const store = installMockChromeStorage({
      qr_studio_history: 'not-an-array',
      qr_studio_settings: 'corrupt',
    });

    await expect(listHistory()).resolves.toEqual([]);
    const defaults = await getSettings();
    expect(defaults).toEqual({
      locale: 'auto',
      defaultExportFormat: 'png',
      defaultExportSize: 512,
      defaultEcc: 'M',
    });

    store.qr_studio_history = [
      null,
      123,
      { id: 'bad-only-id' },
      {
        id: 'valid-1',
        kind: 'scanned',
        content: 'https://ok.test',
        label: 'OK',
        createdAt: 100,
        pinned: false,
      },
    ];
    const filtered = await listHistory();
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.id).toBe('valid-1');

    store.qr_studio_settings = {
      locale: 'fr',
      defaultExportFormat: 'gif',
      defaultExportSize: 999,
      defaultEcc: 'Z',
    };
    const recoveredSettings = await getSettings();
    expect(recoveredSettings).toEqual(defaults);

    const updated = await saveSettings({ locale: 'vi', defaultExportSize: 1024 });
    expect(updated).toEqual({
      locale: 'vi',
      defaultExportFormat: 'png',
      defaultExportSize: 1024,
      defaultEcc: 'M',
    });
  });

  test('sanitizes malformed optional style and templateKind on stored history entries', async () => {
    installMockChromeStorage({
      qr_studio_history: [
        {
          id: 'corrupt-style-str',
          kind: 'created',
          content: 'https://corrupt.example',
          label: 'Corrupt string style',
          createdAt: 200,
          pinned: false,
          templateKind: 'bogus-template',
          style: 'corrupt',
        },
        {
          id: 'partial-style-obj',
          kind: 'created',
          content: 'https://partial.example',
          label: 'Partial style',
          createdAt: 300,
          pinned: true,
          templateKind: 'url',
          style: {
            foreground: 123,
            background: null,
            gradientTo: 456,
            logoSize: Number.NaN,
            dotStyle: 'invalid-dot',
          },
        },
      ],
    });

    const entries = await listHistory();
    expect(entries).toHaveLength(2);

    const corruptEntry = entries[0]!;
    expect(corruptEntry.templateKind).toBeUndefined();
    expect(corruptEntry.style).toBeUndefined();

    const partialEntry = entries[1]!;
    expect(partialEntry.templateKind).toBe('url');
    expect(partialEntry.style).toEqual(DEFAULT_QR_STYLE);
    expect(() => normalizeStyleForQr(partialEntry.style!)).not.toThrow();
    expect(normalizeStyleForQr(partialEntry.style!)).toEqual(DEFAULT_QR_STYLE);
  });
});
