import type { TemplateFormState } from './types';

export type { TemplateFormState } from './types';

export interface VietQrBank {
  readonly bin: string;
  readonly shortName: string;
  readonly name: string;
}

export interface TemplatePayloadResult {
  payload: string;
  error?: string;
}

export const VIETQR_BANKS: ReadonlyArray<VietQrBank> = [
  { bin: '970436', shortName: 'VCB', name: 'Vietcombank' },
  { bin: '970407', shortName: 'TCB', name: 'Techcombank' },
  { bin: '970422', shortName: 'MB', name: 'MB Bank' },
  { bin: '970416', shortName: 'ACB', name: 'ACB' },
  { bin: '970418', shortName: 'BIDV', name: 'BIDV' },
  { bin: '970415', shortName: 'CTG', name: 'VietinBank' },
  { bin: '970432', shortName: 'VPB', name: 'VPBank' },
  { bin: '970423', shortName: 'TPB', name: 'TPBank' },
  { bin: '970441', shortName: 'VIB', name: 'VIB' },
  { bin: '970403', shortName: 'STB', name: 'Sacombank' },
  { bin: '970437', shortName: 'HDB', name: 'HDBank' },
  { bin: '970448', shortName: 'OCB', name: 'OCB' },
  { bin: '970426', shortName: 'MSB', name: 'MSB' },
  { bin: '970443', shortName: 'SHB', name: 'SHB' },
  { bin: '963388', shortName: 'Timo/BVB', name: 'Timo by BVBank' },
];

const NAPAS_GUID = 'A000000727';
const NAPAS_SERVICE_ACCOUNT = 'QRIBFTTA';
const VND_CURRENCY_CODE = '704';
const COUNTRY_CODE_VN = 'VN';
const MAX_TLV_VALUE_LENGTH = 99;
// Tag 62 wraps subtag 08 (4-char TLV header), so max description length is 99 - 4 = 95.
const MAX_VIETQR_DESCRIPTION_LENGTH = MAX_TLV_VALUE_LENGTH - 4;
// Tag 38 has 44 fixed overhead chars around accountNumber (GUID, bank BIN, service code, and nested TLV headers).
const MAX_VIETQR_ACCOUNT_LENGTH = MAX_TLV_VALUE_LENGTH - 44;

/**
 * Computes EMVCo CRC-16/CCITT-FALSE checksum (polynomial 0x1021, init 0xFFFF).
 */
export function computeCrc16Ccitt(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let crc = 0xffff;

  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function escapeWifiField(value: string): string {
  return value.replace(/([\\;,:"])/g, '\\$1');
}

function escapeVcardValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatTlv(tag: string, value: string): string {
  if (value.length > MAX_TLV_VALUE_LENGTH) {
    throw new Error(`EMVCo TLV tag ${tag} value exceeds ${MAX_TLV_VALUE_LENGTH} characters`);
  }
  const length = String(value.length).padStart(2, '0');
  return `${tag}${length}${value}`;
}

function normalizeVietQrAscii(value: string): string {
  return value
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_VIETQR_DESCRIPTION_LENGTH)
    .trim();
}

function sanitizeVietQrAmount(raw: string): { value: string; error?: string } {
  const cleaned = raw.trim().replace(/[,\s]/g, '');
  if (!cleaned) {
    return { value: '' };
  }
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    return { value: '', error: 'Amount must be a positive number' };
  }
  const numeric = Number(cleaned);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return { value: '', error: 'Amount must be greater than 0' };
  }
  const normalized = cleaned.replace(/^0+(?=\d)/, '');
  if (normalized.length > MAX_TLV_VALUE_LENGTH) {
    return { value: '', error: 'Amount is too long' };
  }
  return { value: normalized };
}

function buildWifiPayload(form: Extract<TemplateFormState, { kind: 'wifi' }>): TemplatePayloadResult {
  const ssid = form.ssid.trim();
  if (!ssid) {
    return { payload: '', error: 'Wi-Fi SSID is required' };
  }
  if (form.encryption !== 'nopass' && form.password.length === 0) {
    return { payload: '', error: 'Wi-Fi password is required for secured networks' };
  }

  const segments = [
    `WIFI:T:${form.encryption}`,
    `S:${escapeWifiField(ssid)}`,
  ];
  if (form.encryption !== 'nopass') {
    segments.push(`P:${escapeWifiField(form.password)}`);
  }
  if (form.hidden) {
    segments.push('H:true');
  }
  return { payload: `${segments.join(';')};;` };
}

function buildVcardPayload(form: Extract<TemplateFormState, { kind: 'vcard' }>): TemplatePayloadResult {
  const fullName = form.fullName.trim();
  if (!fullName) {
    return { payload: '', error: 'Full name is required' };
  }

  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${escapeVcardValue(fullName)}`,
  ];

  const optionalFields: ReadonlyArray<readonly [string, string, boolean]> = [
    ['TEL;TYPE=CELL', form.phone, true],
    ['EMAIL;TYPE=INTERNET', form.email, true],
    ['ORG', form.org, true],
    ['TITLE', form.title, true],
    ['URL', form.url, false],
  ];

  for (const [label, rawValue, escapeText] of optionalFields) {
    const trimmed = rawValue.trim();
    if (trimmed) {
      const value = escapeText
        ? escapeVcardValue(trimmed)
        : trimmed.replace(/[\r\n]+/g, '');
      lines.push(`${label}:${value}`);
    }
  }

  lines.push('END:VCARD');
  return { payload: lines.join('\n') };
}

function buildEmailPayload(form: Extract<TemplateFormState, { kind: 'email' }>): TemplatePayloadResult {
  const to = form.to.trim();
  if (!to) {
    return { payload: '', error: 'Recipient email is required' };
  }

  const queryParts: string[] = [];
  const subject = form.subject.trim();
  const body = form.body.trim();
  if (subject) {
    queryParts.push(`subject=${encodeURIComponent(subject)}`);
  }
  if (body) {
    queryParts.push(`body=${encodeURIComponent(body)}`);
  }

  const query = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
  return { payload: `mailto:${to}${query}` };
}

function buildSmsPayload(form: Extract<TemplateFormState, { kind: 'sms' }>): TemplatePayloadResult {
  const phone = form.phone.trim();
  if (!phone) {
    return { payload: '', error: 'Phone number is required' };
  }

  const message = form.message.trim();
  return {
    payload: message ? `SMSTO:${phone}:${message}` : `SMSTO:${phone}`,
  };
}

function buildVietQrPayload(form: Extract<TemplateFormState, { kind: 'vietqr' }>): TemplatePayloadResult {
  const bankBin = form.bankBin.trim();
  if (!/^\d{6}$/.test(bankBin)) {
    return { payload: '', error: 'Valid 6-digit bank BIN is required' };
  }

  const accountNumber = form.accountNumber.trim().replace(/\s+/g, '');
  if (!accountNumber || !/^[A-Za-z0-9]+$/.test(accountNumber)) {
    return { payload: '', error: 'Valid account number is required' };
  }
  if (accountNumber.length > MAX_VIETQR_ACCOUNT_LENGTH) {
    return {
      payload: '',
      error: `Account number must be at most ${MAX_VIETQR_ACCOUNT_LENGTH} characters`,
    };
  }

  const amountResult = sanitizeVietQrAmount(form.amount);
  if (amountResult.error) {
    return { payload: '', error: amountResult.error };
  }

  const isDynamic = amountResult.value.length > 0;
  const beneficiaryInfo =
    formatTlv('00', bankBin) + formatTlv('01', accountNumber);
  const merchantAccountInfo =
    formatTlv('00', NAPAS_GUID) +
    formatTlv('01', beneficiaryInfo) +
    formatTlv('02', NAPAS_SERVICE_ACCOUNT);

  const normalizedDesc = normalizeVietQrAscii(form.description);
  const additionalData = normalizedDesc
    ? formatTlv('62', formatTlv('08', normalizedDesc))
    : '';

  const body =
    formatTlv('00', '01') +
    formatTlv('01', isDynamic ? '12' : '11') +
    formatTlv('38', merchantAccountInfo) +
    formatTlv('53', VND_CURRENCY_CODE) +
    (isDynamic ? formatTlv('54', amountResult.value) : '') +
    formatTlv('58', COUNTRY_CODE_VN) +
    additionalData +
    '6304';

  return { payload: `${body}${computeCrc16Ccitt(body)}` };
}

/**
 * Validates form fields and builds the encoded QR payload for any supported template kind.
 */
export function buildTemplatePayload(form: TemplateFormState): TemplatePayloadResult {
  switch (form.kind) {
    case 'url': {
      const url = form.url.trim();
      return url
        ? { payload: url }
        : { payload: '', error: 'URL is required' };
    }
    case 'text': {
      const text = form.text.trim();
      return text
        ? { payload: text }
        : { payload: '', error: 'Text content is required' };
    }
    case 'wifi':
      return buildWifiPayload(form);
    case 'vcard':
      return buildVcardPayload(form);
    case 'email':
      return buildEmailPayload(form);
    case 'sms':
      return buildSmsPayload(form);
    case 'vietqr':
      return buildVietQrPayload(form);
  }
}
