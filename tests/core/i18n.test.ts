import { describe, expect, test } from 'vitest';
import { MESSAGES, resolveLocale, t, type MessageKey } from '../../src/core/i18n';

const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;

describe('i18n', () => {
  test('resolves explicit locale and auto-detects Vietnamese vs English', () => {
    expect(resolveLocale('vi', 'en-US')).toBe('vi');
    expect(resolveLocale('en', 'vi-VN')).toBe('en');
    expect(resolveLocale('auto', 'vi')).toBe('vi');
    expect(resolveLocale('auto', 'vi-VN')).toBe('vi');
    expect(resolveLocale('auto', 'en-US')).toBe('en');
    expect(resolveLocale('auto', 'ja-JP')).toBe('en');
  });

  test('interpolates variables and keeps complete vi/en parity with zero emojis', () => {
    expect(t('warning.lowContrast', 'en', { ratio: '2.1' })).toContain('2.1');
    expect(t('warning.lowContrast', 'vi', { ratio: '2.1' })).toContain('2.1');
    expect(t('studio.batchOverLimit', 'en', { count: 250 })).toContain('250');

    const enKeys = Object.keys(MESSAGES.en) as MessageKey[];
    const viKeys = Object.keys(MESSAGES.vi) as MessageKey[];
    expect(viKeys.sort()).toEqual(enKeys.sort());

    for (const key of enKeys) {
      expect(MESSAGES.en[key].trim().length).toBeGreaterThan(0);
      expect(MESSAGES.vi[key].trim().length).toBeGreaterThan(0);
      expect(EMOJI_PATTERN.test(MESSAGES.en[key])).toBe(false);
      expect(EMOJI_PATTERN.test(MESSAGES.vi[key])).toBe(false);
    }
  });
});
