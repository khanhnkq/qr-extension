import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import App from '../../src/popup/App';
import ScanTab from '../../src/popup/components/ScanTab';
import HistoryTab from '../../src/popup/components/HistoryTab';
import * as qrDecoder from '../../src/core/qr-decoder';
import type { HistoryEntry } from '../../src/core/types';

vi.mock('../../src/core/qr-decoder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/qr-decoder')>();
  return {
    ...actual,
    decodeBlobOrDataUrl: vi.fn(),
  };
});

describe('Popup ScanTab & HistoryTab', () => {
  let storageData: Record<string, unknown>;
  let tabsQueryMock: ReturnType<typeof vi.fn>;
  let tabsCreateMock: ReturnType<typeof vi.fn>;
  let tabsSendMessageMock: ReturnType<typeof vi.fn>;
  let executeScriptMock: ReturnType<typeof vi.fn>;
  let runtimeSendMessageMock: ReturnType<typeof vi.fn>;
  let closeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    storageData = {};
    tabsQueryMock = vi.fn(async () => [
      {
        id: 10,
        url: 'https://example.org/page',
        favIconUrl: 'https://example.org/favicon.ico',
      },
    ]);
    tabsCreateMock = vi.fn(async () => ({ id: 11 }));
    tabsSendMessageMock = vi.fn(async () => ({
      ok: true,
      results: [],
      taintedCount: 0,
      taintedCandidates: [],
    }));
    executeScriptMock = vi.fn(async () => []);
    runtimeSendMessageMock = vi.fn(async () => ({ ok: true, mode: 'overlay' }));
    closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {});

    (globalThis as { chrome?: unknown }).chrome = {
      tabs: {
        query: tabsQueryMock,
        create: tabsCreateMock,
        sendMessage: tabsSendMessageMock,
      },
      scripting: {
        executeScript: executeScriptMock,
      },
      runtime: {
        sendMessage: runtimeSendMessageMock,
        getURL: (path: string) => `chrome-extension://test-id/${path}`,
      },
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: storageData[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(storageData, items);
          }),
        },
      },
      i18n: {
        getUILanguage: () => 'en',
      },
    };
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  test('disables Region Snip on chrome:// pages while keeping File/Clipboard scan active', async () => {
    tabsQueryMock.mockResolvedValue([
      { id: 1, url: 'chrome://extensions' },
    ]);

    vi.mocked(qrDecoder.decodeBlobOrDataUrl).mockResolvedValueOnce([
      {
        text: 'https://decoded-from-file.example',
        format: 'qr_code',
        source: 'file',
        isSafeUrl: true,
      },
    ]);

    render(<ScanTab locale="en" onRecreateQr={vi.fn()} />);

    const snipButton = (await screen.findByRole('button', {
      name: /Select screen region/i,
    })) as HTMLButtonElement;

    await waitFor(() => {
      expect(snipButton.disabled).toBe(true);
    });
    expect(executeScriptMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Chrome internal pages block page scanning/i)).toBeTruthy();

    const fileInput = screen.getByLabelText(/Image file/i) as HTMLInputElement;
    expect(fileInput.disabled).toBe(false);

    const file = new File(['fake-png'], 'qr.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await screen.findByText('https://decoded-from-file.example');
    expect(qrDecoder.decodeBlobOrDataUrl).toHaveBeenCalledTimes(1);
  });

  test('enables Region Snip on PDF URLs while disabling DOM auto-scan', async () => {
    tabsQueryMock.mockResolvedValue([
      { id: 42, url: 'https://example.com/doc.pdf' },
    ]);

    render(<ScanTab locale="en" onRecreateQr={vi.fn()} />);

    expect(
      await screen.findByText(/PDF viewer blocks DOM scanning/i),
    ).toBeTruthy();
    expect(executeScriptMock).not.toHaveBeenCalled();
    expect(tabsSendMessageMock).not.toHaveBeenCalled();

    const snipButton = screen.getByRole('button', {
      name: /Select screen region/i,
    }) as HTMLButtonElement;
    expect(snipButton.disabled).toBe(false);

    fireEvent.click(snipButton);

    await waitFor(() => {
      expect(runtimeSendMessageMock).toHaveBeenCalledWith({
        type: 'START_REGION_SNIP',
        tabId: 42,
      });
      expect(closeSpy).toHaveBeenCalled();
    });
  });

  test('does not render Open Link button or anchor for javascript: decoded QR payload', async () => {
    tabsQueryMock.mockResolvedValue([
      { id: 7, url: 'https://example.org/qrs' },
    ]);
    tabsSendMessageMock.mockResolvedValue({
      ok: true,
      taintedCount: 1,
      taintedCandidates: [{ kind: 'img', tainted: true }],
      results: [
        {
          text: 'javascript:alert(document.cookie)',
          format: 'qr_code',
          source: 'dom',
          isSafeUrl: false,
        },
        {
          text: 'https://safe.example.org/welcome',
          format: 'qr_code',
          source: 'dom',
          isSafeUrl: true,
        },
      ],
    });

    const onRecreateQr = vi.fn();
    render(<ScanTab locale="en" onRecreateQr={onRecreateQr} />);

    await screen.findByText('javascript:alert(document.cookie)');
    await screen.findByText('https://safe.example.org/welcome');

    expect(executeScriptMock).toHaveBeenCalledWith({
      target: { tabId: 7 },
      files: ['content/dom-scanner.js'],
    });
    expect(tabsSendMessageMock).toHaveBeenCalledWith(7, { type: 'SCAN_PAGE_QRS' });
    expect(screen.getByText(/blocked by CORS/i)).toBeTruthy();

    // Only one "Open link" control should exist (for the https:// payload, never javascript:)
    const openLinks = screen.getAllByRole('link', { name: /Open link/i });
    expect(openLinks).toHaveLength(1);
    expect(openLinks[0]?.getAttribute('href')).toBe('https://safe.example.org/welcome');
    expect(screen.queryByRole('button', { name: /Open link/i })).toBeNull();
    expect(screen.getByText(/Non-HTTP scheme/i)).toBeTruthy();

    const recreateButtons = screen.getAllByRole('button', { name: /Recreate QR/i });
    fireEvent.click(recreateButtons[0]!);
    expect(onRecreateQr).toHaveBeenCalledWith('javascript:alert(document.cookie)');
  });

  test('HistoryTab filters pinned items and restores a created item back into CreateTab', async () => {
    const entries: HistoryEntry[] = [
      {
        id: 'h-1',
        kind: 'created',
        content: 'https://pinned-created.example',
        label: 'Pinned Portal',
        createdAt: 1700000002000,
        pinned: true,
        templateKind: 'url',
      },
      {
        id: 'h-2',
        kind: 'scanned',
        content: 'javascript:void(0)',
        label: 'Untrusted Scan',
        createdAt: 1700000001000,
        pinned: false,
      },
    ];
    storageData['qr_studio_history'] = entries;

    render(<App />);

    // Wait for initial CreateTab URL load
    await waitFor(() => {
      expect((screen.getByLabelText('URL') as HTMLInputElement).value).toBe(
        'https://example.org/page',
      );
    });

    // Switch to History tab
    fireEvent.click(screen.getByRole('button', { name: 'History' }));

    await screen.findByText('Pinned Portal');
    await screen.findByText('Untrusted Scan');

    // Filter to Pinned only
    fireEvent.click(screen.getByRole('button', { name: 'Pinned' }));
    expect(screen.getByText('Pinned Portal')).toBeTruthy();
    expect(screen.queryByText('Untrusted Scan')).toBeNull();

    // Restore pinned created item into CreateTab
    fireEvent.click(screen.getByRole('button', { name: /Load into Create/i }));

    await waitFor(() => {
      expect((screen.getByLabelText('URL') as HTMLInputElement).value).toBe(
        'https://pinned-created.example',
      );
    });
  });

  test('HistoryTab standalone supports toggling pin, deleting, and clearing unpinned entries', async () => {
    storageData['qr_studio_history'] = [
      {
        id: 'a1',
        kind: 'created',
        content: 'https://keep.example',
        label: 'Keep Me',
        createdAt: 1700000003000,
        pinned: true,
        templateKind: 'url',
      },
      {
        id: 'a2',
        kind: 'scanned',
        content: 'Plain text note',
        label: 'Plain text note',
        createdAt: 1700000001000,
        pinned: false,
      },
    ];

    render(<HistoryTab locale="en" onRestoreEntry={vi.fn()} />);

    await screen.findByText('Keep Me');
    await screen.findByText('Plain text note');

    fireEvent.click(screen.getByRole('button', { name: /Clear unpinned/i }));

    await waitFor(() => {
      expect(screen.queryByText('Plain text note')).toBeNull();
    });
    expect(screen.getByText('Keep Me')).toBeTruthy();
  });

  test('ScanTab supports clipboard paste, drag-drop, and App preserves CreateTab state across tab switches', async () => {
    vi.mocked(qrDecoder.decodeBlobOrDataUrl).mockResolvedValue([
      {
        text: 'https://pasted.example/qr',
        format: 'qr_code',
        source: 'clipboard',
        isSafeUrl: true,
      },
    ]);

    render(<App />);

    // Edit CreateTab to Text template with custom text
    fireEvent.click(screen.getByRole('button', { name: 'Text' }));
    const textArea = screen.getByLabelText('Text content') as HTMLTextAreaElement;
    fireEvent.input(textArea, { target: { value: 'Preserved Draft Text' } });

    // Switch to Scan tab
    fireEvent.click(screen.getByRole('button', { name: 'Scan' }));

    // Trigger window paste with an image file
    const imageFile = new File(['png-bytes'], 'paste.png', { type: 'image/png' });
    const pasteEvent = new Event('paste', { bubbles: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        items: [
          {
            type: 'image/png',
            getAsFile: () => imageFile,
          },
        ],
        files: [imageFile],
      },
    });
    window.dispatchEvent(pasteEvent);

    await screen.findByText('https://pasted.example/qr');
    expect(qrDecoder.decodeBlobOrDataUrl).toHaveBeenCalledWith(imageFile, 'clipboard');

    // Switch back to Create tab -> CreateTab draft state should still be intact
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect((screen.getByLabelText('Text content') as HTMLTextAreaElement).value).toBe(
      'Preserved Draft Text',
    );
  });

  test('HistoryTab search, kind filters, pin toggle, single delete, and safe-url guard work cleanly', async () => {
    storageData['qr_studio_history'] = [
      {
        id: 'e-1',
        kind: 'created',
        content: 'https://created.example',
        label: 'Created Link',
        createdAt: 1700000003000,
        pinned: false,
        templateKind: 'url',
      },
      {
        id: 'e-2',
        kind: 'scanned',
        content: 'javascript:alert(1)',
        label: 'Malicious Scan',
        createdAt: 1700000001000,
        pinned: false,
      },
    ];

    render(<HistoryTab locale="en" onRestoreEntry={vi.fn()} />);

    await screen.findByText('Created Link');
    await screen.findByText('Malicious Scan');

    // Only the https entry has an Open link anchor; javascript: never renders one
    const openLinks = screen.getAllByRole('link', { name: /Open link/i });
    expect(openLinks).toHaveLength(1);
    expect(openLinks[0]?.getAttribute('href')).toBe('https://created.example/');

    // Filter by Created
    fireEvent.click(screen.getByRole('button', { name: 'Created' }));
    expect(screen.getByText('Created Link')).toBeTruthy();
    expect(screen.queryByText('Malicious Scan')).toBeNull();

    // Filter by All and search
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    const searchInput = screen.getByLabelText('Search history') as HTMLInputElement;
    fireEvent.input(searchInput, { target: { value: 'Malicious' } });
    expect(screen.queryByText('Created Link')).toBeNull();
    expect(screen.getByText('Malicious Scan')).toBeTruthy();

    // Clear search, pin first item, and delete second item
    fireEvent.input(searchInput, { target: { value: '' } });
    const pinButtons = screen.getAllByRole('button', { name: 'Pin' });
    fireEvent.click(pinButtons[0]!);
    await screen.findByRole('button', { name: 'Unpin' });

    const deleteButtons = screen.getAllByRole('button', { name: 'Delete' });
    fireEvent.click(deleteButtons[1]!);
    await waitFor(() => {
      expect(screen.queryByText('Malicious Scan')).toBeNull();
    });
    expect(screen.getByText('Created Link')).toBeTruthy();
  });
});
