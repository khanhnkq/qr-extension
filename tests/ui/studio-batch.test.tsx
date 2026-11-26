import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import JSZip from 'jszip';
import StudioApp from '../../src/studio/StudioApp';
import SnipApp from '../../src/snip/SnipApp';
import { renderQrBlob } from '../../src/core/qr-encoder';
import { decodeBlobOrDataUrl } from '../../src/core/qr-decoder';

vi.mock('../../src/core/qr-encoder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/qr-encoder')>();
  return {
    ...actual,
    renderQrBlob: vi.fn(async (content: string, _style, format: 'png' | 'svg', sizePx: number) => {
      if (format === 'svg') {
        return new Blob([`<svg data-size="${sizePx}">${content}</svg>`], {
          type: 'image/svg+xml',
        });
      }
      return new Blob([new Uint8Array([137, 80, 78, 71, content.length])], {
        type: 'image/png',
      });
    }),
  };
});

vi.mock('../../src/core/qr-decoder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/core/qr-decoder')>();
  return {
    ...actual,
    decodeBlobOrDataUrl: vi.fn(async () => []),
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
    expect(control.id).toBeTruthy();
    const label = container.querySelector<HTMLLabelElement>(`label[for="${control.id}"]`);
    expect(label, `Missing <label for="${control.id}">`).not.toBeNull();
    const position = label!.compareDocumentPosition(control);
    expect((position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true);
  }
}

describe('StudioApp, BatchPanel & SnipApp', () => {
  let localData: Record<string, unknown>;
  let sessionData: Record<string, unknown>;
  let sessionRemoveMock: ReturnType<typeof vi.fn>;
  let tabsCreateMock: ReturnType<typeof vi.fn>;
  let createdBlobs: Blob[];
  let originalCreateObjectURL: typeof URL.createObjectURL;
  let originalRevokeObjectURL: typeof URL.revokeObjectURL;

  beforeEach(() => {
    localData = {};
    sessionData = {};
    createdBlobs = [];
    sessionRemoveMock = vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        delete sessionData[k];
      }
    });
    tabsCreateMock = vi.fn(async () => ({ id: 99 }));

    (globalThis as { chrome?: unknown }).chrome = {
      tabs: {
        create: tabsCreateMock,
      },
      runtime: {
        getURL: (path: string) => `chrome-extension://test-id/${path}`,
      },
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: localData[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(localData, items);
          }),
        },
        session: {
          get: vi.fn(async (key: string) => ({ [key]: sessionData[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(sessionData, items);
          }),
          remove: sessionRemoveMock,
        },
      },
      i18n: {
        getUILanguage: () => 'en',
      },
    };

    originalCreateObjectURL = URL.createObjectURL;
    originalRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      createdBlobs.push(blob);
      return `blob:test-${createdBlobs.length}`;
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  test('Studio single mode loads and clears studioDraftContent from chrome.storage.session', async () => {
    sessionData['studioDraftContent'] = 'https://example.org/studio-draft';

    const { container } = render(<StudioApp />);

    const urlInput = (await screen.findByLabelText('URL')) as HTMLInputElement;
    await waitFor(() => {
      expect(urlInput.value).toBe('https://example.org/studio-draft');
    });
    expect(sessionRemoveMock).toHaveBeenCalledWith('studioDraftContent');
    expect(sessionData['studioDraftContent']).toBeUndefined();

    await waitFor(() => {
      expect(container.querySelector('[data-testid="qr-preview-canvas"] svg')).not.toBeNull();
    });
    expect(EMOJI_REGEX.test(container.textContent ?? '')).toBe(false);
  });

  test('Studio single mode initializes text template when studioDraftContent is not a safe URL', async () => {
    sessionData['studioDraftContent'] = 'Studio plain text note';

    render(<StudioApp />);

    const textArea = (await screen.findByLabelText('Text content')) as HTMLTextAreaElement;
    await waitFor(() => {
      expect(textArea.value).toBe('Studio plain text note');
    });
    expect(sessionRemoveMock).toHaveBeenCalledWith('studioDraftContent');
  });

  test('Batch mode parses multiline/CSV items, renders preview cards, and builds a non-empty ZIP archive', async () => {
    const { container } = render(<StudioApp />);

    fireEvent.click(screen.getByRole('tab', { name: 'Batch QR' }));

    const batchTextarea = (await screen.findByLabelText(
      /Items \(one per line/i,
    )) as HTMLTextAreaElement;
    fireEvent.input(batchTextarea, {
      target: {
        value: 'alpha,https://alpha.example.com\nhttps://beta.example.com\nbadline,',
      },
    });

    expect(await screen.findByText('2 valid items')).toBeTruthy();
    expect(screen.getByText(/Skipped 1 invalid lines/i)).toBeTruthy();

    await waitFor(() => {
      const previews = container.querySelectorAll('[data-testid="batch-preview-item"]');
      expect(previews.length).toBe(2);
      expect(previews[0]?.querySelector('svg')).not.toBeNull();
      expect(previews[1]?.querySelector('svg')).not.toBeNull();
    });

    const formatSelect = screen.getByLabelText('ZIP file format') as HTMLSelectElement;
    fireEvent.change(formatSelect, { target: { value: 'svg' } });

    const generateBtn = screen.getByRole('button', { name: 'Generate & Download ZIP' });
    fireEvent.click(generateBtn);

    await waitFor(() => {
      expect(createdBlobs.length).toBe(1);
    });

    const zipBlob = createdBlobs[0]!;
    expect(zipBlob.size).toBeGreaterThan(0);

    const zipBuffer = await zipBlob.arrayBuffer();
    const archive = await JSZip.loadAsync(zipBuffer);
    const fileNames = Object.keys(archive.files).sort();
    expect(fileNames).toEqual(['alpha.svg', 'qr-002.svg']);
    const alphaContent = await archive.file('alpha.svg')!.async('string');
    expect(alphaContent).toContain('https://alpha.example.com');

    assertAllFieldsHaveLabelsAbove(container);
    expect(EMOJI_REGEX.test(container.textContent ?? '')).toBe(false);

    // Import .csv file populates batch textarea
    const fileInput = screen.getByLabelText('Import .csv / .txt') as HTMLInputElement;
    const csvFile = new File(['csv-one,https://csv.example.com'], 'batch.csv', {
      type: 'text/csv',
    });
    fireEvent.change(fileInput, { target: { files: [csvFile] } });
    expect(await screen.findByText('1 valid items')).toBeTruthy();
  });

  test('Batch mode prompts inline confirmation before exporting more than 200 QR codes', async () => {
    render(<StudioApp />);

    fireEvent.click(screen.getByRole('tab', { name: 'Batch QR' }));

    const lines = Array.from({ length: 205 }, (_, i) => `item-${i + 1},https://example.com/${i + 1}`);
    const batchTextarea = (await screen.findByLabelText(
      /Items \(one per line/i,
    )) as HTMLTextAreaElement;
    fireEvent.input(batchTextarea, { target: { value: lines.join('\n') } });

    expect(await screen.findByText('205 valid items')).toBeTruthy();

    const generateBtn = screen.getByRole('button', { name: 'Generate & Download ZIP' });
    fireEvent.click(generateBtn);

    const confirmBanner = await screen.findByRole('alert');
    expect(confirmBanner.textContent).toContain('205');
    expect(vi.mocked(renderQrBlob)).not.toHaveBeenCalled();
    expect(createdBlobs).toHaveLength(0);

    // Cancel aborts without generating ZIP
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(createdBlobs).toHaveLength(0);

    // Confirm triggers ZIP generation for all 205 items
    fireEvent.click(generateBtn);
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(
      () => {
        expect(createdBlobs.length).toBe(1);
      },
      { timeout: 5000 },
    );

    expect(vi.mocked(renderQrBlob)).toHaveBeenCalledTimes(205);
    const archive = await JSZip.loadAsync(await createdBlobs[0]!.arrayBuffer());
    expect(Object.keys(archive.files)).toHaveLength(205);
  });

  test('SnipApp shows empty state when pendingSnipScreenshot is missing', async () => {
    render(<SnipApp />);

    expect(
      await screen.findByText(/No pending screenshot found/i),
    ).toBeTruthy();
  });

  test('SnipApp loads pendingSnipScreenshot, decodes dragged region, saves history, and gates Open link safely', async () => {
    const screenshotDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    sessionData['pendingSnipScreenshot'] = {
      dataUrl: screenshotDataUrl,
      tabId: 7,
      pageUrl: 'https://example.org/doc.pdf',
      createdAt: 1700000000000,
    };

    vi.mocked(decodeBlobOrDataUrl).mockResolvedValue([
      {
        text: 'https://safe.example.com/path',
        format: 'qr_code',
        source: 'snip',
        isSafeUrl: true,
      },
      {
        text: 'javascript:alert(1)',
        format: 'qr_code',
        source: 'snip',
        isSafeUrl: false,
      },
    ]);

    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {});

    const { container } = render(<SnipApp />);

    const img = (await screen.findByRole('img')) as HTMLImageElement;
    expect(img.src).toBe(screenshotDataUrl);

    Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 1600 });
    Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 1200 });
    vi.spyOn(img, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      toJSON: () => ({}),
    });

    const stage = container.querySelector('[data-testid="snip-stage"]') as HTMLElement;
    expect(stage).not.toBeNull();

    // Too-small drag (< 8px) must be ignored
    fireEvent.mouseDown(stage, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.mouseMove(window, { clientX: 24, clientY: 24 });
    fireEvent.mouseUp(window, { clientX: 24, clientY: 24 });
    expect(vi.mocked(decodeBlobOrDataUrl)).not.toHaveBeenCalled();
    expect(await screen.findByText(/minimum 8x8 px/i)).toBeTruthy();

    // Valid drag (>= 8px) maps coordinates with naturalWidth / renderedWidth scale (2x)
    fireEvent.mouseDown(stage, { button: 0, clientX: 10, clientY: 20 });
    fireEvent.mouseMove(window, { clientX: 110, clientY: 120 });
    fireEvent.mouseUp(window, { clientX: 110, clientY: 120 });

    await waitFor(() => {
      expect(vi.mocked(decodeBlobOrDataUrl)).toHaveBeenCalledWith(screenshotDataUrl, 'snip', {
        x: 10,
        y: 20,
        width: 100,
        height: 100,
        devicePixelRatio: 2,
      });
    });

    // Safe URL gets Open link; javascript: does not
    expect(await screen.findByText('https://safe.example.com/path')).toBeTruthy();
    expect(screen.getByText('javascript:alert(1)')).toBeTruthy();

    const openLinks = screen.getAllByRole('link', { name: 'Open link' });
    expect(openLinks).toHaveLength(1);
    expect((openLinks[0] as HTMLAnchorElement).href).toBe('https://safe.example.com/path');
    expect(screen.getByText(/Non-HTTP scheme/i)).toBeTruthy();

    // Decoded items saved to history
    await waitFor(() => {
      const history = localData['qr_studio_history'] as Array<{ kind: string; content: string }>;
      expect(Array.isArray(history)).toBe(true);
      expect(history.some((item) => item.kind === 'scanned' && item.content === 'https://safe.example.com/path')).toBe(true);
      expect(history.some((item) => item.kind === 'scanned' && item.content === 'javascript:alert(1)')).toBe(true);
    });

    // Esc resets selection
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(container.querySelector('[data-testid="snip-selection"]')).toBeNull();
    expect(EMOJI_REGEX.test(container.textContent ?? '')).toBe(false);

    // Drag again and reset via Reset selection button
    fireEvent.mouseDown(stage, { button: 0, clientX: 15, clientY: 15 });
    fireEvent.mouseMove(window, { clientX: 65, clientY: 65 });
    fireEvent.mouseUp(window, { clientX: 65, clientY: 65 });
    await waitFor(() => {
      expect(container.querySelector('[data-testid="snip-selection"]')).not.toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset selection' }));
    expect(container.querySelector('[data-testid="snip-selection"]')).toBeNull();

    // Close tab calls window.close()
    fireEvent.click(screen.getByRole('button', { name: 'Close tab' }));
    await waitFor(() => {
      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(sessionRemoveMock).toHaveBeenCalledWith('pendingSnipScreenshot');
    });
  });
});
