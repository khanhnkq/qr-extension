import { sanitizeQrStyle } from './qr-style';
import type { ExtensionSettings, HistoryEntry, QrTemplateKind } from './types';

export const MAX_UNPINNED_HISTORY = 100;

const HISTORY_STORAGE_KEY = 'qr_studio_history';
const SETTINGS_STORAGE_KEY = 'qr_studio_settings';
const DEDUP_WINDOW_MS = 3000;
const MAX_LABEL_LENGTH = 64;

/**
 * Formats QR text into a single-line history label capped at 64 chars.
 */
export function buildHistoryLabel(content: string): string {
  const singleLine = content.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= MAX_LABEL_LENGTH) {
    return singleLine || 'QR Code';
  }
  return `${singleLine.slice(0, MAX_LABEL_LENGTH - 3)}...`;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  locale: 'auto',
  defaultExportFormat: 'png',
  defaultExportSize: 512,
  defaultEcc: 'M',
};

function generateEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const VALID_TEMPLATE_KINDS = new Set<QrTemplateKind>([
  'url',
  'text',
  'wifi',
  'vcard',
  'email',
  'sms',
  'vietqr',
]);

function isValidHistoryEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Partial<HistoryEntry>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    (candidate.kind === 'created' || candidate.kind === 'scanned') &&
    typeof candidate.content === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.createdAt === 'number' &&
    Number.isFinite(candidate.createdAt) &&
    typeof candidate.pinned === 'boolean'
  );
}

function sanitizeHistoryEntry(value: unknown): HistoryEntry | null {
  if (!isValidHistoryEntry(value)) {
    return null;
  }

  const sanitized: HistoryEntry = {
    id: value.id,
    kind: value.kind,
    content: value.content,
    label: value.label,
    createdAt: value.createdAt,
    pinned: value.pinned,
  };

  if (
    typeof value.templateKind === 'string' &&
    VALID_TEMPLATE_KINDS.has(value.templateKind as QrTemplateKind)
  ) {
    sanitized.templateKind = value.templateKind;
  }

  if (value.style && typeof value.style === 'object' && !Array.isArray(value.style)) {
    sanitized.style = sanitizeQrStyle(value.style);
  }

  return sanitized;
}

function sanitizeHistoryArray(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const sanitized: HistoryEntry[] = [];
  for (const item of raw) {
    const entry = sanitizeHistoryEntry(item);
    if (entry) {
      sanitized.push(entry);
    }
  }
  return sanitized;
}

function enforceHistoryLimit(entries: HistoryEntry[]): HistoryEntry[] {
  let unpinnedCount = 0;
  const kept: HistoryEntry[] = [];

  for (const item of entries) {
    if (item.pinned) {
      kept.push(item);
    } else if (unpinnedCount < MAX_UNPINNED_HISTORY) {
      kept.push(item);
      unpinnedCount += 1;
    }
  }

  return kept;
}

async function writeHistory(entries: HistoryEntry[]): Promise<HistoryEntry[]> {
  const normalized = enforceHistoryLimit(entries);
  await chrome.storage.local.set({ [HISTORY_STORAGE_KEY]: normalized });
  return normalized;
}

/**
 * Reads all persisted QR history entries, recovering safely to `[]` if stored
 * data is missing or corrupt.
 */
export async function listHistory(): Promise<HistoryEntry[]> {
  try {
    const data = await chrome.storage.local.get(HISTORY_STORAGE_KEY);
    return sanitizeHistoryArray(data[HISTORY_STORAGE_KEY]);
  } catch {
    return [];
  }
}

/**
 * Prepends a history entry, deduplicating identical `(kind, content)` entries
 * within 3 seconds and evicting oldest unpinned entries beyond 100.
 */
export async function addHistoryEntry(
  entry: Omit<HistoryEntry, 'id' | 'createdAt' | 'pinned'>,
): Promise<HistoryEntry[]> {
  const existing = await listHistory();
  const now = Date.now();

  const duplicateIdx = existing.findIndex(
    (item) =>
      item.kind === entry.kind &&
      item.content === entry.content &&
      Math.abs(now - item.createdAt) <= DEDUP_WINDOW_MS,
  );

  if (duplicateIdx !== -1) {
    const matched = existing[duplicateIdx]!;
    const refreshed: HistoryEntry = {
      ...matched,
      ...entry,
      id: matched.id,
      pinned: matched.pinned,
      createdAt: now,
    };
    const withoutDup = existing.filter((_, idx) => idx !== duplicateIdx);
    return writeHistory([refreshed, ...withoutDup]);
  }

  const created: HistoryEntry = {
    ...entry,
    id: generateEntryId(),
    createdAt: now,
    pinned: false,
  };
  return writeHistory([created, ...existing]);
}

/**
 * Toggles the `pinned` flag for the matching history entry.
 */
export async function togglePinHistory(id: string): Promise<HistoryEntry[]> {
  const existing = await listHistory();
  const updated = existing.map((item) =>
    item.id === id ? { ...item, pinned: !item.pinned } : item,
  );
  return writeHistory(updated);
}

/**
 * Deletes a single history entry by `id`.
 */
export async function deleteHistoryEntry(id: string): Promise<HistoryEntry[]> {
  const existing = await listHistory();
  const updated = existing.filter((item) => item.id !== id);
  return writeHistory(updated);
}

/**
 * Removes all unpinned history entries while preserving pinned entries.
 */
export async function clearUnpinnedHistory(): Promise<HistoryEntry[]> {
  const existing = await listHistory();
  const pinnedOnly = existing.filter((item) => item.pinned);
  return writeHistory(pinnedOnly);
}

function sanitizeSettings(raw: unknown): ExtensionSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const candidate = raw as Partial<ExtensionSettings>;

  const locale: ExtensionSettings['locale'] =
    candidate.locale === 'auto' || candidate.locale === 'vi' || candidate.locale === 'en'
      ? candidate.locale
      : DEFAULT_SETTINGS.locale;

  const defaultExportFormat: ExtensionSettings['defaultExportFormat'] =
    candidate.defaultExportFormat === 'png' || candidate.defaultExportFormat === 'svg'
      ? candidate.defaultExportFormat
      : DEFAULT_SETTINGS.defaultExportFormat;

  const defaultExportSize: ExtensionSettings['defaultExportSize'] =
    candidate.defaultExportSize === 256 ||
    candidate.defaultExportSize === 512 ||
    candidate.defaultExportSize === 1024 ||
    candidate.defaultExportSize === 2048
      ? candidate.defaultExportSize
      : DEFAULT_SETTINGS.defaultExportSize;

  const defaultEcc: ExtensionSettings['defaultEcc'] =
    candidate.defaultEcc === 'L' ||
    candidate.defaultEcc === 'M' ||
    candidate.defaultEcc === 'Q' ||
    candidate.defaultEcc === 'H'
      ? candidate.defaultEcc
      : DEFAULT_SETTINGS.defaultEcc;

  return {
    locale,
    defaultExportFormat,
    defaultExportSize,
    defaultEcc,
  };
}

/**
 * Reads extension settings with per-field fallback to defaults on corrupt data.
 */
export async function getSettings(): Promise<ExtensionSettings> {
  try {
    const data = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
    return sanitizeSettings(data[SETTINGS_STORAGE_KEY]);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Merges a partial settings update with current settings and persists it.
 */
export async function saveSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next = sanitizeSettings({ ...current, ...patch });
  await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: next });
  return next;
}
