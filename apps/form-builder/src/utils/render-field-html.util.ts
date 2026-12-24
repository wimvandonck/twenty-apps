import { CURRENCY_CODES } from 'src/constants/currency-codes';
import { MAX_TEXT_LENGTH } from 'src/constants/max-text-length';
import { DEFAULT_TODAY } from 'src/constants/relative-defaults';
import { type FormField } from 'src/types/form-field';
import { type PublicFormMessages } from 'src/types/public-form-messages';
import { escapeHtml } from 'src/utils/escape-html.util';

const INPUT_TYPES: Partial<Record<FormField['type'], string>> = {
  TEXT: 'text',
  NUMBER: 'number',
  EMAILS: 'email',
  PHONES: 'tel',
};

// One labelled control of the public form. recordKey and field names are
// identifiers, but every value is escaped anyway. countsTowardsTotal marks an
// amount the page adds to the total it shows.
export const renderFieldHtml = (
  recordKey: string,
  field: FormField,
  messages: PublicFormMessages,
  countsTowardsTotal = false,
  // The currency of the form's total, chosen first for an amount that counts.
  totalCurrency?: string,
): string => {
  const id = escapeHtml(`${recordKey}-${field.name}`);
  const target = `data-record="${escapeHtml(recordKey)}" data-field="${escapeHtml(field.name)}"`;
  const required = field.required ? ' required' : '';
  const marker = field.required ? ' <span class="required" aria-hidden="true">*</span>' : '';
  const label = `${escapeHtml(field.label)}${marker}`;
  const defaults = Array.isArray(field.defaultValue) ? field.defaultValue : [field.defaultValue];
  const prefill = typeof field.defaultValue === 'string' ? escapeHtml(field.defaultValue) : '';
  const value = prefill === '' ? '' : ` value="${prefill}"`;
  // "today", "now" and a date and time depend on the visitor's clock and
  // time zone, so the page script fills those in.
  const computed = prefill === '' ? '' : ` data-default="${prefill}"`;
  const parts: Record<string, string> =
    typeof field.defaultValue === 'object' && !Array.isArray(field.defaultValue) ? field.defaultValue : {};
  const options = (field.options ?? [])
    .map((option) => ({
      value: escapeHtml(option.value),
      label: escapeHtml(option.label),
      chosen: defaults.includes(option.value),
    }));

  const part = (name: string, partLabel: string, type = 'text', partRequired = required, marker = '') =>
    `<div><label for="${id}-${name}">${escapeHtml(partLabel)}</label><input id="${id}-${name}" type="${type}" ${target} data-part="${name}"${marker}${type === 'number' ? ' step="any"' : ''}${parts[name] ? ` value="${escapeHtml(parts[name])}"` : ''}${partRequired}></div>`;

  switch (field.type) {
    case 'BOOLEAN':
      return `<div class="field"><label class="check" for="${id}"><input id="${id}" type="checkbox" ${target} data-kind="boolean"${field.defaultValue === true ? ' checked' : ''}${required}><span>${label}</span></label></div>`;
    case 'RICH_TEXT':
      return `<div class="field"><label for="${id}">${label}</label><textarea id="${id}" maxlength="${MAX_TEXT_LENGTH}" ${target}${required}>${prefill}</textarea></div>`;
    case 'DATE_TIME':
      return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="datetime-local" ${target} data-kind="datetime"${computed}${required}></div>`;
    case 'DATE':
      return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="date" ${target}${field.defaultValue === DEFAULT_TODAY ? computed : value}${required}></div>`;
    case 'SELECT':
    case 'RELATION':
      return `<div class="field"><label for="${id}">${label}</label><select id="${id}" ${target}${required}><option value=""></option>${options
        .map((option) => `<option value="${option.value}"${option.chosen ? ' selected' : ''}>${option.label}</option>`)
        .join('')}</select></div>`;
    case 'MULTI_SELECT':
      return `<fieldset><legend>${label}</legend>${options
        .map(
          (option, index) =>
            `<label class="check" for="${id}-${index}"><input id="${id}-${index}" type="checkbox" value="${option.value}" ${target} data-kind="multi"${option.chosen ? ' checked' : ''}><span>${option.label}</span></label>`,
        )
        .join('')}</fieldset>`;
    case 'FULL_NAME':
      return `<fieldset><legend>${label}</legend><div class="row">${part('firstName', messages.firstName)}${part('lastName', messages.lastName)}</div></fieldset>`;
    case 'CURRENCY':
      return `<fieldset><legend>${label}</legend><div class="row">${part('amount', messages.amount, 'number', required, countsTowardsTotal ? ' data-counts' : '')}<div><label for="${id}-currencyCode">${escapeHtml(messages.currency)}</label><select id="${id}-currencyCode" ${target} data-part="currencyCode">${CURRENCY_CODES.map(
        (code) => `<option value="${code}"${(parts.currencyCode || (countsTowardsTotal ? totalCurrency : undefined)) === code ? ' selected' : ''}>${code}</option>`,
      ).join('')}</select></div></div></fieldset>`;
    case 'ADDRESS':
      return `<fieldset><legend>${label}</legend><div class="row">${part('street', messages.street)}${part('postcode', messages.postcode, 'text', '')}${part('city', messages.city, 'text', '')}${part('country', messages.country, 'text', '')}</div></fieldset>`;
    default:
      return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${INPUT_TYPES[field.type] ?? 'text'}" ${field.type === 'NUMBER' ? '' : `maxlength="${MAX_TEXT_LENGTH}" `}${target}${field.type === 'NUMBER' ? ' step="any"' : ''}${field.type === 'LINKS' ? ' inputmode="url" autocomplete="url"' : ''}${value}${required}></div>`;
  }
};
