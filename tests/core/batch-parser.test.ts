import { describe, expect, test } from 'vitest';
import { parseBatchInput, sanitizeFilename } from '../../src/core/batch-parser';

describe('sanitizeFilename', () => {
  test('replaces reserved characters and falls back for empty or dot-only names', () => {
    expect(sanitizeFilename('My / Badge: 1', 1)).toBe('My _ Badge_ 1');
    expect(sanitizeFilename('a\\b*c?d"e<f>g|h', 2)).toBe('a_b_c_d_e_f_g_h');
    expect(sanitizeFilename('', 1)).toBe('qr-001');
    expect(sanitizeFilename('   ', 12)).toBe('qr-012');
    expect(sanitizeFilename('.', 3)).toBe('qr-003');
    expect(sanitizeFilename('..', 4)).toBe('qr-004');
  });

  test('neutralizes path traversal segments', () => {
    const sanitized = sanitizeFilename('../../etc/passwd', 1);
    expect(sanitized).not.toContain('..');
    expect(sanitized).not.toContain('/');
    expect(sanitized).not.toContain('\\');
  });
});

describe('parseBatchInput', () => {
  test('parses plain lines and quoted CSV label,content rows while sanitizing filenames', () => {
    const res = parseBatchInput('https://a.com\n"My / Badge: 1",https://b.com?x=1,2\n\n');
    expect(res.items).toEqual([
      { filename: 'qr-001', content: 'https://a.com' },
      { filename: 'My _ Badge_ 1', content: 'https://b.com?x=1,2' },
    ]);
    expect(res.invalidLines).toEqual([]);
  });

  test('supports RFC-4180 escaped quotes, multiline quoted content, and CRLF', () => {
    const input = [
      '"Badge ""Pro""","Hello, ""World"""',
      '"Multiline","Line 1\nLine 2"',
      'https://example.com/map?ll=10.7,106.6',
    ].join('\r\n');

    const res = parseBatchInput(input);
    expect(res.items).toEqual([
      { filename: 'Badge _Pro_', content: 'Hello, "World"' },
      { filename: 'Multiline', content: 'Line 1\nLine 2' },
      { filename: 'qr-003', content: 'https://example.com/map?ll=10.7,106.6' },
    ]);
    expect(res.invalidLines).toEqual([]);
  });

  test('deduplicates colliding sanitized filenames case-insensitively', () => {
    const res = parseBatchInput(
      [
        'My / Badge,https://1.example.com',
        'My : Badge,https://2.example.com',
        'my * badge,https://3.example.com',
      ].join('\n'),
    );
    expect(res.items).toEqual([
      { filename: 'My _ Badge', content: 'https://1.example.com' },
      { filename: 'My _ Badge-2', content: 'https://2.example.com' },
      { filename: 'my _ badge-3', content: 'https://3.example.com' },
    ]);
  });

  test('tracks 1-based invalid line numbers for empty content or malformed quotes', () => {
    const res = parseBatchInput(
      [
        'valid,https://ok.com',
        'missing-content,',
        '"bad"extra,https://also-bad.com',
        '"unclosed,https://bad.com',
      ].join('\n'),
    );
    expect(res.items).toEqual([{ filename: 'valid', content: 'https://ok.com' }]);
    expect(res.invalidLines).toEqual([2, 3, 4]);
  });
});
