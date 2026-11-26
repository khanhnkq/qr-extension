import {
  IconAlertTriangle,
  IconBolt,
  IconLink,
  IconQrcode,
  IconShieldCheck,
  IconTrash,
  IconWorld,
} from '@tabler/icons-preact';
import { useId } from 'preact/hooks';
import { evaluateQrReadability } from '../core/contrast';
import type { SupportedLocale } from '../core/i18n';
import { t } from '../core/i18n';
import { normalizeStyleForQr } from '../core/qr-encoder';
import type {
  QrCornerStyle,
  QrDotStyle,
  QrErrorCorrection,
  QrStyleConfig,
} from '../core/types';

export interface StyleCustomizerProps {
  style: QrStyleConfig;
  pageFaviconUrl?: string;
  onChange: (next: QrStyleConfig) => void;
  locale: SupportedLocale;
}

const DOT_STYLES: ReadonlyArray<QrDotStyle> = [
  'square',
  'dots',
  'rounded',
  'extra-rounded',
  'classy',
  'classy-rounded',
];

const CORNER_STYLES: ReadonlyArray<QrCornerStyle> = ['square', 'dot', 'extra-rounded'];
const ECC_LEVELS: ReadonlyArray<QrErrorCorrection> = ['L', 'M', 'Q', 'H'];

function svgToDataUri(inner: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#FFFFFF"/><rect x="4" y="4" width="56" height="56" rx="10" fill="none" stroke="#E4E4E7" stroke-width="2"/>${inner}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const LOGO_PRESETS = [
  {
    id: 'qr',
    label: 'QR Mark',
    Icon: IconQrcode,
    dataUrl: svgToDataUri(
      '<rect x="16" y="16" width="12" height="12" rx="2" fill="#0F766E"/><rect x="36" y="16" width="12" height="12" rx="2" fill="#18181B"/><rect x="16" y="36" width="12" height="12" rx="2" fill="#18181B"/><rect x="36" y="36" width="12" height="12" rx="2" fill="#0F766E"/>',
    ),
  },
  {
    id: 'link',
    label: 'Link Mark',
    Icon: IconLink,
    dataUrl: svgToDataUri(
      '<path d="M26 38l12-12M23 31l-4 4a6 6 0 0 0 8 8l4-4M41 33l4-4a6 6 0 0 0-8-8l-4 4" fill="none" stroke="#0F766E" stroke-width="4" stroke-linecap="round"/>',
    ),
  },
  {
    id: 'shield',
    label: 'Shield Mark',
    Icon: IconShieldCheck,
    dataUrl: svgToDataUri(
      '<path d="M32 14l14 6v11c0 9-6 15-14 19-8-4-14-10-14-19V20l14-6z" fill="none" stroke="#18181B" stroke-width="3.5"/><path d="M25 32l5 5 9-9" fill="none" stroke="#0F766E" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
    ),
  },
  {
    id: 'bolt',
    label: 'Bolt Mark',
    Icon: IconBolt,
    dataUrl: svgToDataUri(
      '<path d="M35 15L20 34h11l-2 15 15-19H33l2-15z" fill="#0F766E"/>',
    ),
  },
] as const;

const LABEL_CLASS = 'block text-[11px] font-medium text-text-secondary mb-1';
const SELECT_CLASS =
  'w-full h-8 px-2 text-xs bg-surface border border-border rounded-[6px] text-text-primary focus:border-accent disabled:opacity-60';
const HEX_INPUT_CLASS =
  'w-full h-8 px-2 text-xs font-mono bg-surface border border-border rounded-[6px] text-text-primary focus:border-accent';

function normalizeColorPickerValue(hex: string, fallback: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim()) ? hex.trim() : fallback;
}

function ColorField(props: {
  idPrefix: string;
  label: string;
  value: string;
  fallback: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  return (
    <div class="flex items-end gap-1.5">
      <div class="flex-1">
        <label htmlFor={`${props.idPrefix}-hex`} class={LABEL_CLASS}>
          {props.label}
        </label>
        <input
          id={`${props.idPrefix}-hex`}
          type="text"
          disabled={props.disabled}
          value={props.value}
          onInput={(e) => props.onChange(e.currentTarget.value)}
          class={HEX_INPUT_CLASS}
        />
      </div>
      <div class="flex flex-col items-center">
        <label htmlFor={`${props.idPrefix}-color`} class="sr-only">
          {props.label} picker
        </label>
        <input
          id={`${props.idPrefix}-color`}
          type="color"
          disabled={props.disabled}
          value={normalizeColorPickerValue(props.value, props.fallback)}
          onInput={(e) => props.onChange(e.currentTarget.value)}
          class="h-8 w-8 p-0.5 bg-surface border border-border rounded-[6px] cursor-pointer disabled:opacity-50"
        />
      </div>
    </div>
  );
}

/**
 * Shared QR visual customizer (colors, module geometry, logo presets, and readability guardrails).
 */
export default function StyleCustomizer({
  style,
  pageFaviconUrl,
  onChange,
  locale,
}: StyleCustomizerProps) {
  const id = useId();
  const normalized = normalizeStyleForQr(style);
  const hasLogo = normalized.logoDataUrl.trim().length > 0;
  const readability = evaluateQrReadability(normalized);
  const ratioText = readability.contrastRatio.toFixed(1);

  const applyLogo = (logoDataUrl: string) => {
    onChange({
      ...style,
      logoDataUrl,
      errorCorrectionLevel: logoDataUrl.trim().length > 0 ? 'H' : style.errorCorrectionLevel,
    });
  };

  const handleLogoUpload = (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        applyLogo(reader.result);
      }
    };
    reader.readAsDataURL(file);
    input.value = '';
  };

  return (
    <div class="flex flex-col gap-3 pt-2 border-t border-border">
      <div class="flex items-center justify-between text-[11px] text-text-secondary">
        <span class="font-medium tabular-nums">
          {t('style.contrastLabel', locale, { ratio: ratioText })}
        </span>
        {hasLogo && (
          <span
            data-testid="ecc-forced-badge"
            class="px-1.5 py-0.5 text-[10px] font-mono font-medium rounded-[6px] bg-accent-subtle text-accent border border-accent/25"
          >
            ECC: H
          </span>
        )}
      </div>

      {readability.warnings.length > 0 && (
        <div
          role="alert"
          class="flex items-start gap-2 p-2 text-[11px] leading-snug rounded-[6px] bg-warning-bg text-warning border border-warning/25"
        >
          <IconAlertTriangle size={14} strokeWidth={1.75} class="shrink-0 mt-0.5" />
          <div class="flex flex-col gap-0.5">
            {readability.warnings.map((warning) => (
              <span key={warning}>
                {warning === 'low-contrast' && t('warning.lowContrast', locale, { ratio: ratioText })}
                {warning === 'oversized-logo' && t('warning.oversizedLogo', locale)}
                {warning === 'transparent-dark-risk' && t('warning.transparentDarkRisk', locale)}
              </span>
            ))}
          </div>
        </div>
      )}

      <div class="grid grid-cols-2 gap-2">
        <ColorField
          idPrefix={`${id}-fg`}
          label={t('style.foreground', locale)}
          value={style.foreground}
          fallback="#18181B"
          onChange={(foreground) => onChange({ ...style, foreground })}
        />

        <ColorField
          idPrefix={`${id}-bg`}
          label={t('style.background', locale)}
          value={style.background}
          fallback="#FFFFFF"
          disabled={style.transparentBg}
          onChange={(background) => onChange({ ...style, background })}
        />

        <div class="flex flex-col gap-1">
          <label htmlFor={`${id}-use-grad`} class={LABEL_CLASS}>
            {t('style.useGradient', locale)}
          </label>
          <div class="h-8 flex items-center px-2 bg-surface border border-border rounded-[6px]">
            <input
              id={`${id}-use-grad`}
              type="checkbox"
              checked={style.useGradient}
              onChange={(e) => onChange({ ...style, useGradient: e.currentTarget.checked })}
              class="h-3.5 w-3.5 accent-accent cursor-pointer"
            />
          </div>
        </div>

        <div class="flex flex-col gap-1">
          <label htmlFor={`${id}-trans-bg`} class={LABEL_CLASS}>
            {t('style.transparentBg', locale)}
          </label>
          <div class="h-8 flex items-center px-2 bg-surface border border-border rounded-[6px]">
            <input
              id={`${id}-trans-bg`}
              type="checkbox"
              checked={style.transparentBg}
              onChange={(e) => onChange({ ...style, transparentBg: e.currentTarget.checked })}
              class="h-3.5 w-3.5 accent-accent cursor-pointer"
            />
          </div>
        </div>

        {style.useGradient && (
          <div class="col-span-2">
            <ColorField
              idPrefix={`${id}-grad`}
              label={t('style.gradientTo', locale)}
              value={style.gradientTo}
              fallback="#0F766E"
              onChange={(gradientTo) => onChange({ ...style, gradientTo })}
            />
          </div>
        )}

        <div>
          <label htmlFor={`${id}-dot-style`} class={LABEL_CLASS}>
            {t('style.dotStyle', locale)}
          </label>
          <select
            id={`${id}-dot-style`}
            value={style.dotStyle}
            onChange={(e) =>
              onChange({ ...style, dotStyle: e.currentTarget.value as QrDotStyle })
            }
            class={SELECT_CLASS}
          >
            {DOT_STYLES.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${id}-ecc`} class={LABEL_CLASS}>
            {t('style.ecc', locale)}
          </label>
          <select
            id={`${id}-ecc`}
            value={normalized.errorCorrectionLevel}
            disabled={hasLogo}
            onChange={(e) =>
              onChange({
                ...style,
                errorCorrectionLevel: e.currentTarget.value as QrErrorCorrection,
              })
            }
            class={SELECT_CLASS}
          >
            {ECC_LEVELS.map((lvl) => (
              <option key={lvl} value={lvl}>
                {lvl}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${id}-corner-sq`} class={LABEL_CLASS}>
            {t('style.cornerSquare', locale)}
          </label>
          <select
            id={`${id}-corner-sq`}
            value={style.cornerSquareStyle}
            onChange={(e) =>
              onChange({
                ...style,
                cornerSquareStyle: e.currentTarget.value as QrCornerStyle,
              })
            }
            class={SELECT_CLASS}
          >
            {CORNER_STYLES.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${id}-corner-dot`} class={LABEL_CLASS}>
            {t('style.cornerDot', locale)}
          </label>
          <select
            id={`${id}-corner-dot`}
            value={style.cornerDotStyle}
            onChange={(e) =>
              onChange({
                ...style,
                cornerDotStyle: e.currentTarget.value as QrCornerStyle,
              })
            }
            class={SELECT_CLASS}
          >
            {CORNER_STYLES.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {hasLogo && (
        <p class="text-[11px] text-accent">{t('style.eccForcedLogo', locale)}</p>
      )}

      <div class="flex flex-col gap-2 pt-2 border-t border-border">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-medium text-text-secondary">
            {t('style.logoSection', locale)}
          </span>
          {hasLogo && (
            <button
              type="button"
              onClick={() => applyLogo('')}
              class="inline-flex items-center gap-1 text-[11px] text-danger hover:underline cursor-pointer"
            >
              <IconTrash size={12} strokeWidth={1.75} />
              {t('style.removeLogo', locale)}
            </button>
          )}
        </div>

        <div class="flex items-center gap-1.5">
          {LOGO_PRESETS.map(({ id: presetId, label, Icon, dataUrl }) => {
            const active = style.logoDataUrl === dataUrl;
            return (
              <button
                key={presetId}
                type="button"
                aria-label={label}
                aria-pressed={active}
                onClick={() => applyLogo(dataUrl)}
                class={`h-8 w-8 inline-flex items-center justify-center rounded-[6px] border cursor-pointer ${
                  active
                    ? 'border-accent bg-accent-subtle text-accent'
                    : 'border-border bg-surface text-text-secondary hover:bg-surface-muted'
                }`}
              >
                <Icon size={16} strokeWidth={1.75} />
              </button>
            );
          })}
          <button
            type="button"
            disabled={!pageFaviconUrl}
            onClick={() => pageFaviconUrl && applyLogo(pageFaviconUrl)}
            class="flex-1 h-8 px-2 inline-flex items-center justify-center gap-1.5 text-[11px] font-medium rounded-[6px] border border-border bg-surface text-text-primary hover:bg-surface-muted disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <IconWorld size={14} strokeWidth={1.75} />
            {t('style.useFavicon', locale)}
          </button>
        </div>

        <div>
          <label htmlFor={`${id}-logo-file`} class={LABEL_CLASS}>
            {t('style.uploadLogo', locale)}
          </label>
          <input
            id={`${id}-logo-file`}
            type="file"
            accept="image/*"
            onChange={handleLogoUpload}
            class="block w-full text-[11px] text-text-secondary file:mr-2 file:h-7 file:px-2.5 file:rounded-[6px] file:border file:border-border file:bg-surface file:text-[11px] file:font-medium file:text-text-primary hover:file:bg-surface-muted cursor-pointer"
          />
        </div>

        <div>
          <label htmlFor={`${id}-logo-size`} class={LABEL_CLASS}>
            {t('style.logoSize', locale)} ({Math.round(style.logoSize * 100)}%)
          </label>
          <input
            id={`${id}-logo-size`}
            type="range"
            min="0.15"
            max="0.30"
            step="0.01"
            value={style.logoSize}
            onInput={(e) =>
              onChange({ ...style, logoSize: Number.parseFloat(e.currentTarget.value) })
            }
            class="w-full accent-accent cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
