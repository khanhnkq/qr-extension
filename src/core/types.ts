export type QrTemplateKind =
  | 'url'
  | 'text'
  | 'wifi'
  | 'vcard'
  | 'email'
  | 'sms'
  | 'vietqr';

export type QrErrorCorrection = 'L' | 'M' | 'Q' | 'H';

export type QrDotStyle =
  | 'square'
  | 'dots'
  | 'rounded'
  | 'extra-rounded'
  | 'classy'
  | 'classy-rounded';

export type QrCornerStyle = 'square' | 'dot' | 'extra-rounded';

export interface QrStyleConfig {
  foreground: string;
  gradientTo: string;
  useGradient: boolean;
  background: string;
  transparentBg: boolean;
  dotStyle: QrDotStyle;
  cornerSquareStyle: QrCornerStyle;
  cornerDotStyle: QrCornerStyle;
  errorCorrectionLevel: QrErrorCorrection;
  logoDataUrl: string;
  logoSize: number;
  margin: number;
}

export type TemplateFormState =
  | { kind: 'url'; url: string }
  | { kind: 'text'; text: string }
  | {
      kind: 'wifi';
      ssid: string;
      password: string;
      encryption: 'WPA' | 'WEP' | 'nopass';
      hidden: boolean;
    }
  | {
      kind: 'vcard';
      fullName: string;
      phone: string;
      email: string;
      org: string;
      title: string;
      url: string;
    }
  | { kind: 'email'; to: string; subject: string; body: string }
  | { kind: 'sms'; phone: string; message: string }
  | {
      kind: 'vietqr';
      bankBin: string;
      accountNumber: string;
      amount: string;
      description: string;
    };

export type DecodedQrSource =
  | 'dom'
  | 'snip'
  | 'file'
  | 'clipboard'
  | 'context-menu';

export interface DecodedQrResult {
  text: string;
  format: 'qr_code';
  source: DecodedQrSource;
  isSafeUrl: boolean;
  thumbnailDataUrl?: string;
}

export interface HistoryEntry {
  id: string;
  kind: 'created' | 'scanned';
  content: string;
  label: string;
  createdAt: number;
  pinned: boolean;
  templateKind?: QrTemplateKind;
  style?: QrStyleConfig;
}

export interface ExtensionSettings {
  locale: 'auto' | 'vi' | 'en';
  defaultExportFormat: 'png' | 'svg';
  defaultExportSize: 256 | 512 | 1024 | 2048;
  defaultEcc: QrErrorCorrection;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  devicePixelRatio: number;
}

export interface DomQrCandidate {
  kind: 'img' | 'canvas' | 'svg';
  src?: string;
  rect?: { x: number; y: number; width: number; height: number };
  tainted?: boolean;
}

export type RuntimeMessage =
  | { type: 'SCAN_PAGE_QRS' }
  | { type: 'START_REGION_SNIP'; tabId?: number }
  | { type: 'SNIP_COMPLETE'; cropRect: CropRect }
  | { type: 'SNIP_CANCELLED' }
  | {
      type: 'OFFSCREEN_DECODE';
      imageUrl?: string;
      dataUrl?: string;
      cropRect?: CropRect;
      source: DecodedQrSource;
    }
  | {
      type: 'OFFSCREEN_RENDER_QR';
      content: string;
      style?: Partial<QrStyleConfig>;
      sizePx?: number;
      format?: 'png' | 'svg';
    }
  | {
      type: 'SHOW_DECODE_TOAST';
      results: DecodedQrResult[];
      error?: string;
    }
  | {
      type: 'SHOW_QR_MODAL';
      content: string;
      label?: string;
      pngDataUrl?: string;
    }
  | { type: 'OPEN_STUDIO'; content?: string };
