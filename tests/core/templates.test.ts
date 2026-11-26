import { describe, expect, test } from 'vitest';
import {
  VIETQR_BANKS,
  buildTemplatePayload,
  computeCrc16Ccitt,
} from '../../src/core/templates';

describe('VIETQR_BANKS', () => {
  test('includes all required Napas 247 banks with exact BINs', () => {
    const binMap = new Map(VIETQR_BANKS.map((b) => [b.bin, b]));
    expect(binMap.get('970436')?.shortName).toBe('VCB');
    expect(binMap.get('970407')?.shortName).toBe('TCB');
    expect(binMap.get('970422')?.shortName).toBe('MB');
    expect(binMap.get('970416')?.shortName).toBe('ACB');
    expect(binMap.get('970418')?.shortName).toBe('BIDV');
    expect(binMap.get('970415')?.shortName).toBe('CTG');
    expect(binMap.get('970432')?.shortName).toBe('VPB');
    expect(binMap.get('970423')?.shortName).toBe('TPB');
    expect(binMap.get('970441')?.shortName).toBe('VIB');
    expect(binMap.get('970403')?.shortName).toBe('STB');
    expect(binMap.get('970437')?.shortName).toBe('HDB');
    expect(binMap.get('970448')?.shortName).toBe('OCB');
    expect(binMap.get('970426')?.shortName).toBe('MSB');
    expect(binMap.get('970443')?.shortName).toBe('SHB');
    expect(binMap.get('963388')?.shortName).toContain('Timo');
    expect(VIETQR_BANKS.length).toBeGreaterThanOrEqual(15);
  });
});

describe('computeCrc16Ccitt', () => {
  test('computes standard CRC16-CCITT-FALSE check value for 123456789', () => {
    expect(computeCrc16Ccitt('123456789')).toBe('29B1');
  });

  test('returns zero-padded 4-character uppercase hex string', () => {
    const crc = computeCrc16Ccitt('000201010211');
    expect(crc).toMatch(/^[0-9A-F]{4}$/);
  });
});

describe('buildTemplatePayload', () => {
  test('builds URL and Text payloads and validates empty input', () => {
    expect(buildTemplatePayload({ kind: 'url', url: '  https://example.com/path  ' })).toEqual({
      payload: 'https://example.com/path',
    });
    expect(buildTemplatePayload({ kind: 'url', url: '   ' }).error).toBeDefined();

    expect(buildTemplatePayload({ kind: 'text', text: '  Hello QR  ' })).toEqual({
      payload: 'Hello QR',
    });
    expect(buildTemplatePayload({ kind: 'text', text: '' }).error).toBeDefined();
  });

  test('escapes Wi-Fi special characters and handles hidden SSID', () => {
    const res = buildTemplatePayload({
      kind: 'wifi',
      ssid: 'Cafe;Home:1\\',
      password: 'p;w:d',
      encryption: 'WPA',
      hidden: true,
    });
    expect(res.error).toBeUndefined();
    expect(res.payload).toBe('WIFI:T:WPA;S:Cafe\\;Home\\:1\\\\;P:p\\;w\\:d;H:true;;');
  });

  test('handles nopass Wi-Fi and validates missing SSID or password', () => {
    const open = buildTemplatePayload({
      kind: 'wifi',
      ssid: 'Guest,Net',
      password: '',
      encryption: 'nopass',
      hidden: false,
    });
    expect(open).toEqual({ payload: 'WIFI:T:nopass;S:Guest\\,Net;;' });

    expect(
      buildTemplatePayload({
        kind: 'wifi',
        ssid: '  ',
        password: 'secret',
        encryption: 'WPA',
        hidden: false,
      }).error,
    ).toBeDefined();

    expect(
      buildTemplatePayload({
        kind: 'wifi',
        ssid: 'Office',
        password: '',
        encryption: 'WPA',
        hidden: false,
      }).error,
    ).toBeDefined();
  });

  test('builds valid vCard 3.0 payload and escapes special characters', () => {
    const res = buildTemplatePayload({
      kind: 'vcard',
      fullName: 'Nguyen An',
      phone: '0901234567',
      email: 'an@example.com',
      org: 'Acme, Corp; Ltd',
      title: 'Dev\\Lead',
      url: 'https://an.dev',
    });
    expect(res.error).toBeUndefined();
    expect(res.payload).toContain('BEGIN:VCARD\nVERSION:3.0\nFN:Nguyen An');
    expect(res.payload).toContain('TEL;TYPE=CELL:0901234567');
    expect(res.payload).toContain('EMAIL;TYPE=INTERNET:an@example.com');
    expect(res.payload).toContain('ORG:Acme\\, Corp\\; Ltd');
    expect(res.payload).toContain('TITLE:Dev\\\\Lead');
    expect(res.payload).toContain('URL:https://an.dev');
    expect(res.payload.endsWith('\nEND:VCARD')).toBe(true);

    expect(
      buildTemplatePayload({
        kind: 'vcard',
        fullName: ' ',
        phone: '0901234567',
        email: '',
        org: '',
        title: '',
        url: '',
      }).error,
    ).toBeDefined();
  });

  test('builds Email mailto and SMS payloads and validates required fields', () => {
    const mail = buildTemplatePayload({
      kind: 'email',
      to: 'an@example.com',
      subject: 'Hello World',
      body: 'Line 1\nLine 2',
    });
    expect(mail).toEqual({
      payload: 'mailto:an@example.com?subject=Hello%20World&body=Line%201%0ALine%202',
    });

    const mailOnlyTo = buildTemplatePayload({
      kind: 'email',
      to: 'an@example.com',
      subject: '',
      body: '  ',
    });
    expect(mailOnlyTo).toEqual({ payload: 'mailto:an@example.com' });
    expect(
      buildTemplatePayload({ kind: 'email', to: '', subject: 'Hi', body: '' }).error,
    ).toBeDefined();

    const sms = buildTemplatePayload({
      kind: 'sms',
      phone: '+84901234567',
      message: 'Xin chao',
    });
    expect(sms).toEqual({ payload: 'SMSTO:+84901234567:Xin chao' });

    const smsNoMsg = buildTemplatePayload({
      kind: 'sms',
      phone: '0901234567',
      message: '   ',
    });
    expect(smsNoMsg).toEqual({ payload: 'SMSTO:0901234567' });
    expect(buildTemplatePayload({ kind: 'sms', phone: '', message: 'hi' }).error).toBeDefined();
  });

  test('builds valid dynamic EMVCo VietQR payload with normalized ASCII description', () => {
    const res = buildTemplatePayload({
      kind: 'vietqr',
      bankBin: '970436',
      accountNumber: '0123456789',
      amount: '50000',
      description: 'Cà phê sữa đá',
    });
    expect(res.error).toBeUndefined();
    expect(res.payload.startsWith('000201010212')).toBe(true);
    expect(res.payload).toContain('A000000727');
    expect(res.payload).toContain('QRIBFTTA');
    expect(res.payload).toContain('000697043601100123456789');
    expect(res.payload).toContain('5303704');
    expect(res.payload).toContain('540550000');
    expect(res.payload).toContain('5802VN');
    expect(res.payload).toContain('62170813Ca phe sua da');
    const bodyWithoutCrc = res.payload.slice(0, -4);
    expect(bodyWithoutCrc.endsWith('6304')).toBe(true);
    expect(res.payload.slice(-4)).toBe(computeCrc16Ccitt(bodyWithoutCrc));
  });

  test('builds static EMVCo VietQR payload when amount is empty and sanitizes comma amounts', () => {
    const staticQr = buildTemplatePayload({
      kind: 'vietqr',
      bankBin: '970407',
      accountNumber: '19033334444555',
      amount: '',
      description: '',
    });
    expect(staticQr.error).toBeUndefined();
    expect(staticQr.payload.startsWith('000201010211')).toBe(true);
    expect(staticQr.payload).not.toContain('540');
    expect(staticQr.payload).not.toContain('62');
    expect(staticQr.payload.slice(-4)).toBe(computeCrc16Ccitt(staticQr.payload.slice(0, -4)));

    const commaQr = buildTemplatePayload({
      kind: 'vietqr',
      bankBin: '970407',
      accountNumber: '19033334444555',
      amount: '100,000',
      description: 'Coffee',
    });
    expect(commaQr.error).toBeUndefined();
    expect(commaQr.payload).toContain('5406100000');
  });

  test('returns validation errors for invalid VietQR inputs', () => {
    expect(
      buildTemplatePayload({
        kind: 'vietqr',
        bankBin: '',
        accountNumber: '0123456789',
        amount: '',
        description: '',
      }).error,
    ).toBeDefined();

    expect(
      buildTemplatePayload({
        kind: 'vietqr',
        bankBin: '123',
        accountNumber: '0123456789',
        amount: '',
        description: '',
      }).error,
    ).toBeDefined();

    expect(
      buildTemplatePayload({
        kind: 'vietqr',
        bankBin: '970436',
        accountNumber: '   ',
        amount: '',
        description: '',
      }).error,
    ).toBeDefined();

    expect(
      buildTemplatePayload({
        kind: 'vietqr',
        bankBin: '970436',
        accountNumber: '0123456789',
        amount: '-5000',
        description: '',
      }).error,
    ).toBeDefined();

    expect(
      buildTemplatePayload({
        kind: 'vietqr',
        bankBin: '970436',
        accountNumber: '0123456789',
        amount: '0',
        description: '',
      }).error,
    ).toBeDefined();

    expect(
      buildTemplatePayload({
        kind: 'vietqr',
        bankBin: '970436',
        accountNumber: '0123456789',
        amount: 'abc',
        description: '',
      }).error,
    ).toBeDefined();

    expect(
      buildTemplatePayload({
        kind: 'vietqr',
        bankBin: '970436',
        accountNumber: '1'.repeat(56),
        amount: '',
        description: '',
      }).error,
    ).toBeDefined();
  });

  test('keeps nested EMVCo TLV tags 38 and 62 within 2-digit lengths at boundaries', () => {
    const maxAccount = '9'.repeat(55);
    const longVietnameseDesc =
      'Thanh toán đơn hàng số ' + 'Cà phê sữa đá '.repeat(10);
    const res = buildTemplatePayload({
      kind: 'vietqr',
      bankBin: '970436',
      accountNumber: maxAccount,
      amount: '50000',
      description: longVietnameseDesc,
    });
    expect(res.error).toBeUndefined();

    // Parse top-level EMVCo TLV tags to verify lengths are strictly 2-digit and cover full payload
    let cursor = 0;
    const tags: Array<{ tag: string; len: number; value: string }> = [];
    while (cursor < res.payload.length) {
      const tag = res.payload.slice(cursor, cursor + 2);
      const lenStr = res.payload.slice(cursor + 2, cursor + 4);
      expect(lenStr).toMatch(/^\d{2}$/);
      const len = Number(lenStr);
      const value = res.payload.slice(cursor + 4, cursor + 4 + len);
      expect(value).toHaveLength(len);
      tags.push({ tag, len, value });
      cursor += 4 + len;
    }
    expect(cursor).toBe(res.payload.length);

    const tag38 = tags.find((t) => t.tag === '38');
    const tag62 = tags.find((t) => t.tag === '62');
    expect(tag38?.len).toBe(99);
    expect(tag62?.len).toBeLessThanOrEqual(99);
    expect(tag62?.value.startsWith('08')).toBe(true);
    expect(res.payload.slice(-4)).toBe(computeCrc16Ccitt(res.payload.slice(0, -4)));
  });
});
