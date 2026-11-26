import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import type { SupportedLocale } from '../core/i18n';
import { t } from '../core/i18n';
import { VIETQR_BANKS } from '../core/templates';
import type { QrTemplateKind, TemplateFormState } from '../core/types';

export interface TemplateFormProps {
  form: TemplateFormState;
  onChange: (next: TemplateFormState) => void;
  locale: SupportedLocale;
  compact?: boolean;
}

const TEMPLATE_KINDS: ReadonlyArray<QrTemplateKind> = [
  'url',
  'text',
  'wifi',
  'vcard',
  'email',
  'sms',
  'vietqr',
];

const LABEL_CLASS = 'block text-[11px] font-medium text-text-secondary';
const INPUT_CLASS =
  'w-full h-8 px-2.5 text-xs bg-surface border border-border rounded-[6px] text-text-primary placeholder:text-text-muted focus:border-accent';
const MONO_INPUT_CLASS = `${INPUT_CLASS} font-mono`;
const TEXTAREA_CLASS =
  'w-full px-2.5 py-1.5 text-xs bg-surface border border-border rounded-[6px] text-text-primary placeholder:text-text-muted focus:border-accent resize-y';
const SELECT_CLASS =
  'w-full h-8 px-2 text-xs bg-surface border border-border rounded-[6px] text-text-primary focus:border-accent';

export function createDefaultForm(kind: QrTemplateKind, initialUrl = ''): TemplateFormState {
  switch (kind) {
    case 'url':
      return { kind: 'url', url: initialUrl };
    case 'text':
      return { kind: 'text', text: '' };
    case 'wifi':
      return { kind: 'wifi', ssid: '', password: '', encryption: 'WPA', hidden: false };
    case 'vcard':
      return {
        kind: 'vcard',
        fullName: '',
        phone: '',
        email: '',
        org: '',
        title: '',
        url: '',
      };
    case 'email':
      return { kind: 'email', to: '', subject: '', body: '' };
    case 'sms':
      return { kind: 'sms', phone: '', message: '' };
    case 'vietqr':
      return {
        kind: 'vietqr',
        bankBin: VIETQR_BANKS[0]?.bin ?? '970436',
        accountNumber: '',
        amount: '',
        description: '',
      };
  }
}

function Field(props: { id: string; label: string; children: ComponentChildren }) {
  return (
    <div class="flex flex-col gap-1">
      <label htmlFor={props.id} class={LABEL_CLASS}>
        {props.label}
      </label>
      {props.children}
    </div>
  );
}

/**
 * Shared QR payload template selector and form fields for Popup and Studio.
 */
export default function TemplateForm({
  form,
  onChange,
  locale,
  compact = false,
}: TemplateFormProps) {
  const baseId = useId();

  const handleTemplateSelect = (kind: QrTemplateKind) => {
    if (kind !== form.kind) {
      onChange(createDefaultForm(kind, form.kind === 'url' ? form.url : ''));
    }
  };

  return (
    <div class="flex flex-col gap-2.5">
      <div
        role="group"
        aria-label="QR template"
        class={compact ? 'grid grid-cols-4 gap-1' : 'flex flex-wrap gap-1.5'}
      >
        {TEMPLATE_KINDS.map((kind) => {
          const active = form.kind === kind;
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={active}
              onClick={() => handleTemplateSelect(kind)}
              class={`h-7 px-2 text-[11px] font-medium rounded-[6px] border transition-colors cursor-pointer ${
                active
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface text-text-secondary border-border hover:bg-surface-muted hover:text-text-primary'
              }`}
            >
              {t(`template.${kind}`, locale)}
            </button>
          );
        })}
      </div>

      {form.kind === 'url' && (
        <Field id={`${baseId}-url`} label={t('field.url', locale)}>
          <input
            id={`${baseId}-url`}
            type="url"
            value={form.url}
            placeholder="https://example.com"
            onInput={(e) => onChange({ ...form, url: e.currentTarget.value })}
            class={MONO_INPUT_CLASS}
          />
        </Field>
      )}

      {form.kind === 'text' && (
        <Field id={`${baseId}-text`} label={t('field.text', locale)}>
          <textarea
            id={`${baseId}-text`}
            rows={compact ? 3 : 4}
            value={form.text}
            onInput={(e) => onChange({ ...form, text: e.currentTarget.value })}
            class={TEXTAREA_CLASS}
          />
        </Field>
      )}

      {form.kind === 'wifi' && (
        <div class="grid grid-cols-2 gap-2">
          <div class="col-span-2">
            <Field id={`${baseId}-wifi-ssid`} label={t('field.wifiSsid', locale)}>
              <input
                id={`${baseId}-wifi-ssid`}
                type="text"
                value={form.ssid}
                onInput={(e) => onChange({ ...form, ssid: e.currentTarget.value })}
                class={INPUT_CLASS}
              />
            </Field>
          </div>
          <Field id={`${baseId}-wifi-enc`} label={t('field.wifiEncryption', locale)}>
            <select
              id={`${baseId}-wifi-enc`}
              value={form.encryption}
              onChange={(e) =>
                onChange({
                  ...form,
                  encryption: e.currentTarget.value as 'WPA' | 'WEP' | 'nopass',
                })
              }
              class={SELECT_CLASS}
            >
              <option value="WPA">{t('field.wifiEncryptionWpa', locale)}</option>
              <option value="WEP">{t('field.wifiEncryptionWep', locale)}</option>
              <option value="nopass">{t('field.wifiEncryptionNone', locale)}</option>
            </select>
          </Field>
          <Field id={`${baseId}-wifi-hidden`} label={t('field.wifiHidden', locale)}>
            <div class="h-8 flex items-center px-2.5 bg-surface border border-border rounded-[6px]">
              <input
                id={`${baseId}-wifi-hidden`}
                type="checkbox"
                checked={form.hidden}
                onChange={(e) => onChange({ ...form, hidden: e.currentTarget.checked })}
                class="h-3.5 w-3.5 accent-accent cursor-pointer"
              />
            </div>
          </Field>
          {form.encryption !== 'nopass' && (
            <div class="col-span-2">
              <Field id={`${baseId}-wifi-pass`} label={t('field.wifiPassword', locale)}>
                <input
                  id={`${baseId}-wifi-pass`}
                  type="text"
                  value={form.password}
                  onInput={(e) => onChange({ ...form, password: e.currentTarget.value })}
                  class={MONO_INPUT_CLASS}
                />
              </Field>
            </div>
          )}
        </div>
      )}

      {form.kind === 'vcard' && (
        <div class="grid grid-cols-2 gap-2">
          <div class="col-span-2">
            <Field id={`${baseId}-vc-name`} label={t('field.vcardFullName', locale)}>
              <input
                id={`${baseId}-vc-name`}
                type="text"
                value={form.fullName}
                onInput={(e) => onChange({ ...form, fullName: e.currentTarget.value })}
                class={INPUT_CLASS}
              />
            </Field>
          </div>
          <Field id={`${baseId}-vc-phone`} label={t('field.vcardPhone', locale)}>
            <input
              id={`${baseId}-vc-phone`}
              type="tel"
              value={form.phone}
              onInput={(e) => onChange({ ...form, phone: e.currentTarget.value })}
              class={MONO_INPUT_CLASS}
            />
          </Field>
          <Field id={`${baseId}-vc-email`} label={t('field.vcardEmail', locale)}>
            <input
              id={`${baseId}-vc-email`}
              type="email"
              value={form.email}
              onInput={(e) => onChange({ ...form, email: e.currentTarget.value })}
              class={INPUT_CLASS}
            />
          </Field>
          <Field id={`${baseId}-vc-org`} label={t('field.vcardOrg', locale)}>
            <input
              id={`${baseId}-vc-org`}
              type="text"
              value={form.org}
              onInput={(e) => onChange({ ...form, org: e.currentTarget.value })}
              class={INPUT_CLASS}
            />
          </Field>
          <Field id={`${baseId}-vc-title`} label={t('field.vcardTitle', locale)}>
            <input
              id={`${baseId}-vc-title`}
              type="text"
              value={form.title}
              onInput={(e) => onChange({ ...form, title: e.currentTarget.value })}
              class={INPUT_CLASS}
            />
          </Field>
          <div class="col-span-2">
            <Field id={`${baseId}-vc-url`} label={t('field.vcardUrl', locale)}>
              <input
                id={`${baseId}-vc-url`}
                type="url"
                value={form.url}
                onInput={(e) => onChange({ ...form, url: e.currentTarget.value })}
                class={MONO_INPUT_CLASS}
              />
            </Field>
          </div>
        </div>
      )}

      {form.kind === 'email' && (
        <div class="flex flex-col gap-2">
          <Field id={`${baseId}-email-to`} label={t('field.emailTo', locale)}>
            <input
              id={`${baseId}-email-to`}
              type="email"
              value={form.to}
              onInput={(e) => onChange({ ...form, to: e.currentTarget.value })}
              class={INPUT_CLASS}
            />
          </Field>
          <Field id={`${baseId}-email-subj`} label={t('field.emailSubject', locale)}>
            <input
              id={`${baseId}-email-subj`}
              type="text"
              value={form.subject}
              onInput={(e) => onChange({ ...form, subject: e.currentTarget.value })}
              class={INPUT_CLASS}
            />
          </Field>
          <Field id={`${baseId}-email-body`} label={t('field.emailBody', locale)}>
            <textarea
              id={`${baseId}-email-body`}
              rows={2}
              value={form.body}
              onInput={(e) => onChange({ ...form, body: e.currentTarget.value })}
              class={TEXTAREA_CLASS}
            />
          </Field>
        </div>
      )}

      {form.kind === 'sms' && (
        <div class="flex flex-col gap-2">
          <Field id={`${baseId}-sms-phone`} label={t('field.smsPhone', locale)}>
            <input
              id={`${baseId}-sms-phone`}
              type="tel"
              value={form.phone}
              onInput={(e) => onChange({ ...form, phone: e.currentTarget.value })}
              class={MONO_INPUT_CLASS}
            />
          </Field>
          <Field id={`${baseId}-sms-msg`} label={t('field.smsMessage', locale)}>
            <textarea
              id={`${baseId}-sms-msg`}
              rows={2}
              value={form.message}
              onInput={(e) => onChange({ ...form, message: e.currentTarget.value })}
              class={TEXTAREA_CLASS}
            />
          </Field>
        </div>
      )}

      {form.kind === 'vietqr' && (
        <div class="grid grid-cols-2 gap-2">
          <div class="col-span-2">
            <Field id={`${baseId}-vqr-bank`} label={t('field.vietqrBank', locale)}>
              <select
                id={`${baseId}-vqr-bank`}
                value={form.bankBin}
                onChange={(e) => onChange({ ...form, bankBin: e.currentTarget.value })}
                class={SELECT_CLASS}
              >
                {VIETQR_BANKS.map((bank) => (
                  <option key={bank.bin} value={bank.bin}>
                    {bank.shortName} - {bank.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field id={`${baseId}-vqr-acc`} label={t('field.vietqrAccount', locale)}>
            <input
              id={`${baseId}-vqr-acc`}
              type="text"
              value={form.accountNumber}
              onInput={(e) => onChange({ ...form, accountNumber: e.currentTarget.value })}
              class={MONO_INPUT_CLASS}
            />
          </Field>
          <Field id={`${baseId}-vqr-amt`} label={t('field.vietqrAmount', locale)}>
            <input
              id={`${baseId}-vqr-amt`}
              type="text"
              inputMode="numeric"
              value={form.amount}
              onInput={(e) => onChange({ ...form, amount: e.currentTarget.value })}
              class={`${MONO_INPUT_CLASS} tabular-nums`}
            />
          </Field>
          <div class="col-span-2">
            <Field id={`${baseId}-vqr-desc`} label={t('field.vietqrDescription', locale)}>
              <input
                id={`${baseId}-vqr-desc`}
                type="text"
                value={form.description}
                onInput={(e) => onChange({ ...form, description: e.currentTarget.value })}
                class={INPUT_CLASS}
              />
            </Field>
          </div>
        </div>
      )}
    </div>
  );
}
