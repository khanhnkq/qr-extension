import { describe, expect, test } from 'vitest';
import { isSafeOpenableUrl, normalizeHttpUrl } from '../../src/core/url-safety';

describe('url-safety', () => {
  test('allows http/https and rejects javascript/data/file schemes', () => {
    expect(isSafeOpenableUrl('https://example.com/path?a=1')).toBe(true);
    expect(isSafeOpenableUrl('http://localhost:3000')).toBe(true);
    expect(isSafeOpenableUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeOpenableUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeOpenableUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeOpenableUrl('WIFI:T:WPA;S:Home;;')).toBe(false);
  });

  test('rejects other non-http schemes and invalid inputs', () => {
    expect(isSafeOpenableUrl('')).toBe(false);
    expect(isSafeOpenableUrl('   ')).toBe(false);
    expect(isSafeOpenableUrl('example.com')).toBe(false);
    expect(isSafeOpenableUrl('/relative/path')).toBe(false);
    expect(isSafeOpenableUrl('JAVASCRIPT:alert(1)')).toBe(false);
    expect(isSafeOpenableUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeOpenableUrl('blob:https://example.com/123')).toBe(false);
    expect(isSafeOpenableUrl('about:blank')).toBe(false);
    expect(isSafeOpenableUrl('ftp://example.com/file')).toBe(false);
    expect(isSafeOpenableUrl('mailto:user@example.com')).toBe(false);
    expect(isSafeOpenableUrl('tel:+84901234567')).toBe(false);
  });

  test('normalizes valid http/https urls and returns null for unsafe ones', () => {
    expect(normalizeHttpUrl('  HTTPS://Example.COM/Path?a=1#top  ')).toBe(
      'https://example.com/Path?a=1#top',
    );
    expect(normalizeHttpUrl('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(normalizeHttpUrl('  javascript:void(0)  ')).toBeNull();
    expect(normalizeHttpUrl('not a url')).toBeNull();
  });
});
