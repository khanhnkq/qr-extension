export interface BatchItem {
  filename: string;
  content: string;
}

export interface BatchParseResult {
  items: BatchItem[];
  invalidLines: number[];
}

interface ParsedField {
  value: string;
  quoted: boolean;
}

interface ParsedRecord {
  startLine: number;
  fields: ParsedField[];
  malformed: boolean;
}

const RESERVED_FILENAME_CHARS = /[\\/:*?"<>|\x00-\x1f\x7f]/g;
const PATH_TRAVERSAL_DOTS = /\.{2,}/g;
const MAX_FILENAME_LENGTH = 120;
const UNQUOTED_HTTP_URL = /^https?:\/\//i;

/**
 * Sanitizes a user-provided label into a safe filename stem, replacing reserved
 * filesystem characters and path traversal segments, or falling back to
 * `qr-001` style naming when empty.
 */
export function sanitizeFilename(name: string, fallbackIndex: number): string {
  const fallback = `qr-${String(fallbackIndex).padStart(3, '0')}`;
  const trimmed = name.trim();
  if (!trimmed) {
    return fallback;
  }

  const cleaned = trimmed
    .replace(RESERVED_FILENAME_CHARS, '_')
    .replace(PATH_TRAVERSAL_DOTS, '_')
    .slice(0, MAX_FILENAME_LENGTH)
    .trim();

  if (!cleaned || /^[._\s]+$/.test(cleaned)) {
    return fallback;
  }

  return cleaned;
}

function splitCsvRecords(raw: string): ParsedRecord[] {
  const records: ParsedRecord[] = [];
  let fields: ParsedField[] = [];
  let value = '';
  let inQuotes = false;
  let fieldQuoted = false;
  let afterClosingQuote = false;
  let atFieldStart = true;
  let malformed = false;
  let recordStartLine = 1;
  let currentLine = 1;

  const pushField = (): void => {
    fields.push({ value, quoted: fieldQuoted });
    value = '';
    fieldQuoted = false;
    afterClosingQuote = false;
    atFieldStart = true;
  };

  const pushRecord = (): void => {
    pushField();
    records.push({ startLine: recordStartLine, fields, malformed });
    fields = [];
    malformed = false;
  };

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];

    if (inQuotes) {
      if (ch === '"') {
        if (raw[i + 1] === '"') {
          value += '"';
          i += 1;
        } else {
          inQuotes = false;
          afterClosingQuote = true;
        }
      } else {
        if (ch === '\r' && raw[i + 1] === '\n') {
          value += '\n';
          i += 1;
          currentLine += 1;
        } else {
          if (ch === '\n') {
            currentLine += 1;
          }
          value += ch;
        }
      }
      continue;
    }

    if (ch === '\r' && raw[i + 1] === '\n') {
      pushRecord();
      i += 1;
      currentLine += 1;
      recordStartLine = currentLine;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      pushRecord();
      currentLine += 1;
      recordStartLine = currentLine;
      continue;
    }

    if (ch === ',') {
      pushField();
      continue;
    }

    if (afterClosingQuote) {
      if (ch !== ' ' && ch !== '\t') {
        malformed = true;
      }
      continue;
    }

    if (atFieldStart && ch === '"') {
      inQuotes = true;
      fieldQuoted = true;
      atFieldStart = false;
      continue;
    }

    atFieldStart = false;
    value += ch;
  }

  if (inQuotes) {
    malformed = true;
  }

  const hasPendingData =
    !atFieldStart || fields.length > 0 || value.length > 0 || malformed;
  if (hasPendingData) {
    pushRecord();
  }

  return records;
}

function deduplicateFilename(baseName: string, usedNames: Set<string>): string {
  let candidate = baseName;
  let suffix = 2;

  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${baseName}-${suffix}`;
    suffix += 1;
  }

  usedNames.add(candidate.toLowerCase());
  return candidate;
}

/**
 * Parses multiline plain text or RFC-4180 CSV (`label,content`) input into
 * batch QR items with sanitized, deduplicated filenames and 1-based invalid
 * line numbers.
 */
export function parseBatchInput(raw: string): BatchParseResult {
  const records = splitCsvRecords(raw);
  const items: BatchItem[] = [];
  const invalidLines: number[] = [];
  const usedNames = new Set<string>();

  for (const record of records) {
    if (record.malformed) {
      invalidLines.push(record.startLine);
      continue;
    }

    let rawLabel = '';
    let content = '';

    if (record.fields.length === 1) {
      const onlyField = record.fields[0];
      if (!onlyField.quoted && onlyField.value.trim() === '') {
        continue;
      }
      content = onlyField.value.trim();
      if (!content) {
        invalidLines.push(record.startLine);
        continue;
      }
    } else {
      const firstField = record.fields[0];
      if (!firstField.quoted && UNQUOTED_HTTP_URL.test(firstField.value.trim())) {
        content = record.fields.map((f) => f.value).join(',').trim();
      } else {
        rawLabel = firstField.value;
        content = record.fields
          .slice(1)
          .map((f) => f.value)
          .join(',')
          .trim();
      }

      if (!content) {
        invalidLines.push(record.startLine);
        continue;
      }
    }

    const sanitized = sanitizeFilename(rawLabel, items.length + 1);
    const filename = deduplicateFilename(sanitized, usedNames);
    items.push({ filename, content });
  }

  return { items, invalidLines };
}
