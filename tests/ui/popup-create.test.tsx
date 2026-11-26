import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import App from '../../src/popup/App';
import CreateTab from '../../src/popup/components/CreateTab';
import QrPreviewCard from '../../src/components/QrPreviewCard';
import { DEFAULT_QR_STYLE, renderQrBlob } from '../../src/core/qr-encoder';
import { DEFAULT_SETTINGS } from '../../src/core/storage';

vi.mock('../../src/core/qr-encoder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/qr-encoder')>();
  return {
    ...actual,
    renderQrBlob: vi.fn((...args: Parameters<typeof actual.renderQrBlob>) =>
      actual.renderQrBlob(...args),
    ),
  };
});

const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

function assertAllFieldsHaveLabelsAbove(container: Element): void {
  const controls = Array.from(
    container.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input, select, textarea',
    ),
  );
  expect(controls.length).toBeGreaterThan(0);

  for (const control of controls) {
    expect(control.id, `Control ${control.tagName} (${control.type}) must have an id`).toBeTruthy();
    const label = container.querySelector<HTMLLabelElement>(`label[for="${control.id}"]`);
    expect(label, `Missing <label for="${control.id}">`).not.toBeNull();
    const position = label!.compareDocumentPosition(control);
    expect(
      (position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      `<label for="${control.id}"> must appear before its control`,
    ).toBe(true);
  }
}

describe('Popup CreateTab & Shell', () => {
  let storageData: Record<string, unknown>;
  let tabsQueryMock: ReturnType<typeof vi.fn>;
  let tabsCreateMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    storageData = {};
    tabsQueryMock = vi.fn(async () => [
      {
        id: 1,
        url: 'https://example.org/docs',
        favIconUrl: 'https://example.org/favicon.ico',
      },
    ]);
    tabsCreateMock = vi.fn(async () => ({ id: 2 }));

    (globalThis as { chrome?: unknown }).chrome = {
      tabs: {
        query: tabsQueryMock,
        create: tabsCreateMock,
      },
      runtime: {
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

  test('auto-populates current tab URL on mount and switches templates cleanly', async () => {
    const { container } = render(<App />);

    const urlInput = await screen.findByLabelText('URL');
    await waitFor(() => {
      expect((urlInput as HTMLInputElement).value).toBe('https://example.org/docs');
    });

    await waitFor(() => {
      expect(container.querySelector('[data-testid="qr-preview-canvas"] svg')).not.toBeNull();
    });

    // Switch to Wi-Fi template
    fireEvent.click(screen.getByRole('button', { name: 'Wi-Fi' }));
    const ssidInput = screen.getByLabelText('Network name (SSID)') as HTMLInputElement;
    const passInput = screen.getByLabelText('Password') as HTMLInputElement;
    fireEvent.input(ssidInput, { target: { value: 'StudioNet' } });
    fireEvent.input(passInput, { target: { value: 'secret123' } });
    await waitFor(() => {
      expect(container.querySelector('[data-testid="qr-preview-canvas"] svg')).not.toBeNull();
    });

    // Switch to VietQR template
    fireEvent.click(screen.getByRole('button', { name: 'VietQR' }));
    const bankSelect = screen.getByLabelText('Bank') as HTMLSelectElement;
    const accountInput = screen.getByLabelText('Account number') as HTMLInputElement;
    expect(bankSelect.value).toBe('970436');
    fireEvent.input(accountInput, { target: { value: '0123456789' } });
    await waitFor(() => {
      expect(container.querySelector('[data-testid="qr-preview-canvas"] svg')).not.toBeNull();
    });

    // Open Studio button launches studio.html
    fireEvent.click(screen.getByRole('button', { name: 'Studio / Batch' }));
    expect(tabsCreateMock).toHaveBeenCalledWith({
      url: 'chrome-extension://test-id/src/studio/studio.html',
    });
  });

  test('shows low-contrast warning and forces ECC H badge when logo is added on light foreground', async () => {
    const onSavedHistory = vi.fn();
    render(
      <CreateTab
        initialUrl="https://example.com"
        initialFaviconUrl="data:image/png;base64,AAA"
        settings={DEFAULT_SETTINGS}
        locale="en"
        onSavedHistory={onSavedHistory}
      />,
    );

    // Expand Customize & Logo section
    const customizeToggle = screen.getByRole('button', { name: /Customize & Logo/i });
    fireEvent.click(customizeToggle);

    // Set foreground to light grey for low contrast against white background
    const fgHexInput = screen.getByLabelText('QR color') as HTMLInputElement;
    fireEvent.input(fgHexInput, { target: { value: '#E4E4E7' } });

    // Click Use page favicon
    const faviconBtn = screen.getByRole('button', { name: 'Use page favicon' });
    fireEvent.click(faviconBtn);

    const alertBanner = await screen.findByRole('alert');
    expect(alertBanner.textContent).toContain('Low contrast');

    const eccBadge = screen.getByTestId('ecc-forced-badge');
    expect(eccBadge.textContent).toContain('H');
    expect(screen.getByText(/Error correction is locked to H/i)).toBeTruthy();

    const eccSelect = screen.getByLabelText('Error correction') as HTMLSelectElement;
    expect(eccSelect.disabled).toBe(true);
    expect(eccSelect.value).toBe('H');
  });

  test('labels appear above inputs with zero emoji characters', async () => {
    const { container } = render(<App />);

    await waitFor(() => {
      expect((screen.getByLabelText('URL') as HTMLInputElement).value).toBe(
        'https://example.org/docs',
      );
    });

    const templateNames = ['URL', 'Text', 'Wi-Fi', 'vCard', 'Email', 'SMS', 'VietQR'];
    for (const templateName of templateNames) {
      fireEvent.click(screen.getByRole('button', { name: templateName }));
      assertAllFieldsHaveLabelsAbove(container);
      expect(EMOJI_REGEX.test(container.textContent ?? '')).toBe(false);
    }

    // Expand Customize & Logo and verify labels & zero emojis
    fireEvent.click(screen.getByRole('button', { name: /Customize & Logo/i }));
    assertAllFieldsHaveLabelsAbove(container);
    expect(EMOJI_REGEX.test(container.textContent ?? '')).toBe(false);

    // Open Settings Drawer and verify labels & zero emojis
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    assertAllFieldsHaveLabelsAbove(container);
    expect(EMOJI_REGEX.test(container.textContent ?? '')).toBe(false);
  });

  test('saves created QR to history and switches locale via SettingsDrawer', async () => {
    render(<App />);

    await waitFor(() => {
      expect((screen.getByLabelText('URL') as HTMLInputElement).value).toBe(
        'https://example.org/docs',
      );
    });

    // Save to history
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      const history = storageData['qr_studio_history'] as Array<{ kind: string; content: string }>;
      expect(Array.isArray(history)).toBe(true);
      expect(history[0]?.kind).toBe('created');
      expect(history[0]?.content).toBe('https://example.org/docs');
    });

    // Switch locale to Vietnamese in Settings
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const localeSelect = screen.getByLabelText('Language') as HTMLSelectElement;
    fireEvent.change(localeSelect, { target: { value: 'vi' } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Tạo QR' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Quét QR' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Lịch sử' })).toBeTruthy();
    });
  });

  test('QrPreviewCard catches clipboard and renderQrBlob rejections and awaits onSaveHistory', async () => {
    const unhandledErrors: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => {
      unhandledErrors.push(event.reason);
    };
    window.addEventListener('unhandledrejection', onUnhandled);

    const originalClipboard = navigator.clipboard;
    const originalClipboardItem = globalThis.ClipboardItem;

    try {
      const writeMock = vi.fn().mockRejectedValueOnce(new Error('Clipboard write denied'));
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { write: writeMock },
      });
      (globalThis as { ClipboardItem?: unknown }).ClipboardItem = class MockClipboardItem {
        constructor(public readonly items: Record<string, Blob>) {}
      };

      let resolveSave!: () => void;
      const savePromise = new Promise<void>((resolve) => {
        resolveSave = resolve;
      });
      const onSaveHistory = vi.fn(() => savePromise);

      render(
        <QrPreviewCard
          payload="https://example.com"
          style={DEFAULT_QR_STYLE}
          defaultSize={512}
          locale="en"
          onSaveHistory={onSaveHistory}
        />,
      );

      // 1) navigator.clipboard.write rejects -> inline error alert, no unhandled rejection
      vi.mocked(renderQrBlob).mockResolvedValueOnce(new Blob(['png'], { type: 'image/png' }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy image' }));

      const clipboardAlert = await screen.findByRole('alert');
      expect(clipboardAlert.textContent).toContain('Clipboard write denied');
      expect(unhandledErrors).toHaveLength(0);

      // 2) renderQrBlob rejects on download -> inline error alert and button re-enabled
      vi.mocked(renderQrBlob).mockRejectedValueOnce(new Error('PNG render failed'));
      const pngBtn = screen.getByRole('button', { name: 'PNG' }) as HTMLButtonElement;
      fireEvent.click(pngBtn);

      const renderAlert = await screen.findByRole('alert');
      expect(renderAlert.textContent).toContain('PNG render failed');
      await waitFor(() => {
        expect(pngBtn.disabled).toBe(false);
      });
      expect(unhandledErrors).toHaveLength(0);

      // 3) onSaveHistory is awaited before showing "Saved"
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(onSaveHistory).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('button', { name: 'Saved' })).toBeNull();
      resolveSave();
      await screen.findByRole('button', { name: 'Saved' });
    } finally {
      window.removeEventListener('unhandledrejection', onUnhandled);
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
      (globalThis as { ClipboardItem?: unknown }).ClipboardItem = originalClipboardItem;
    }
  });

  test('restoreEntry with templateKind vcard restores into multiline text template rather than url', async () => {
    const vcardPayload = 'BEGIN:VCARD\nVERSION:3.0\nFN:Ada Lovelace\nEND:VCARD';
    const onSavedHistory = vi.fn();

    render(
      <CreateTab
        initialUrl="https://example.com"
        restoreEntry={{
          id: 'hist-1',
          kind: 'created',
          content: vcardPayload,
          label: 'Ada Lovelace',
          createdAt: 1700000000000,
          pinned: false,
          templateKind: 'vcard',
        }}
        settings={DEFAULT_SETTINGS}
        locale="en"
        onSavedHistory={onSavedHistory}
      />,
    );

    const textArea = (await screen.findByLabelText('Text content')) as HTMLTextAreaElement;
    expect(textArea.tagName).toBe('TEXTAREA');
    expect(textArea.value).toBe(vcardPayload);
    expect(screen.queryByLabelText('URL')).toBeNull();
  });
});
