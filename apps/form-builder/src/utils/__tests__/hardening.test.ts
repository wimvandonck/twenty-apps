import { describe, expect, it, vi } from 'vitest';

import { FORM_PAGE_SCRIPT } from 'src/constants/form-page-script';
import { HONEYPOT_FIELD_NAME } from 'src/constants/honeypot-field-name';
import { type FormDefinition } from 'src/types/form-definition';
import { type FormPicker } from 'src/types/form-picker';
import { type FormRecord } from 'src/types/form-record';
import { type PickerChoice } from 'src/types/picker-choice';
import { type RecordApi } from 'src/types/record-api';
import { buildEmbedSnippet } from 'src/utils/build-embed-snippet.util';
import { describeError } from 'src/utils/describe-error.util';
import { enforceRequiredFields } from 'src/utils/enforce-required-fields.util';
import { getPickerSourceObjects } from 'src/utils/get-picker-source-objects.util';
import { getPublicFormMessages } from 'src/utils/get-public-form-messages.util';
import { buildPickerFilter } from 'src/utils/load-picker-choices.util';
import { openFormDefinition } from 'src/utils/open-form-definition.util';
import { parseFormDefinition } from 'src/utils/parse-form-definition.util';
import { processSubmission } from 'src/utils/process-submission.util';
import { renderFormHtml } from 'src/utils/render-form-html.util';
import { setFieldOptions } from 'src/utils/set-field-options.util';
import { toFieldValue } from 'src/utils/to-field-value.util';
import { toPublicFormLocale } from 'src/utils/to-public-form-locale.util';

import { COMPANY, DEFINITION, NEWSLETTER, NOTE_TARGET, PERSON, field } from './fixtures';

const { messages: MESSAGES } = getPublicFormMessages(undefined, undefined);

const VALUES = {
  person: { name: { firstName: 'Ada', lastName: 'Lovelace' }, emails: 'ada@example.com' },
  company: { name: 'Analytical Engines' },
};

const createApi = (overrides: Partial<RecordApi> = {}): RecordApi => ({
  findIdByFilter: vi.fn(async () => null),
  read: vi.fn(async () => ({})),
  create: vi.fn(async (objectNamePlural: string) => `${objectNamePlural}-id`),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  ...overrides,
});

const PRODUCTS: FormPicker = {
  key: 'picker1',
  label: 'Products',
  required: false,
  single: false,
  maxQuantity: 10,
  source: { objectNamePlural: 'products', priceFieldName: 'price', filters: [] },
  line: {
    objectNamePlural: 'orderLines',
    sourceJoinColumnName: 'productId',
    quantityFieldName: 'quantity',
    unitPriceFieldName: 'unitPrice',
    lineTotalFieldName: null,
    links: [],
    copies: [],
  },
};
const MUG_USD: PickerChoice = { id: 'mug', label: 'Mug', priceMicros: 8_000_000, currencyCode: 'USD', record: {} };
const DONATION: FormRecord = {
  key: 'donation',
  objectNameSingular: 'donation',
  objectNamePlural: 'donations',
  label: 'Donation',
  mode: 'CREATE',
  fields: [
    { name: 'amount', label: 'Amount', type: 'CURRENCY', required: false },
    { name: 'tip', label: 'Tip', type: 'CURRENCY', required: false },
    { name: 'fee', label: 'Fee', type: 'CURRENCY', required: false, hidden: true, defaultValue: { amount: '5', currencyCode: 'EUR' } },
  ],
};

describe('picker sources', () => {
  it('drops a picker that offers people, payments or memberships and keeps the rest of the form', () => {
    const withSource = (objectNamePlural: string) =>
      parseFormDefinition({ ...DEFINITION, pickers: [{ ...PRODUCTS, source: { ...PRODUCTS.source, objectNamePlural } }] });

    expect(withSource('products')?.pickers).toHaveLength(1);
    expect(withSource('people')?.pickers).toEqual([]);
    expect(withSource('payments')?.pickers).toEqual([]);
    expect(withSource('memberships')?.pickers).toEqual([]);
  });

  it('offers only objects a form may write and a visitor may see as a source in the builder', () => {
    expect(getPickerSourceObjects([PERSON, COMPANY, NOTE_TARGET]).map(({ nameSingular }) => nameSingular)).toEqual(['company']);
  });

  it('sends no filter that has no value yet', () => {
    expect(buildPickerFilter([{ fieldName: 'eventId', value: '' }, { fieldName: 'isAvailable', value: true }])).toBe('isAvailable[eq]:true');
    expect(buildPickerFilter([{ fieldName: 'eventId', value: '' }])).toBeUndefined();
  });
});

describe('a failed submission and matched records', () => {
  it('leaves a matched record untouched when a later write fails', async () => {
    const api = createApi({
      findIdByFilter: vi.fn(async (objectNamePlural: string) => (objectNamePlural === 'people' ? 'existing' : null)),
      create: vi.fn(async (objectNamePlural: string) => {
        if (objectNamePlural === 'messageListMembers') throw new Error('boom');

        return `${objectNamePlural}-id`;
      }),
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await processSubmission({ ...DEFINITION, lists: [NEWSLETTER] }, VALUES, api, MESSAGES);

    log.mockRestore();
    expect(result).toMatchObject({ ok: false, status: 500 });
    expect(api.update).not.toHaveBeenCalled();
    expect(api.remove).toHaveBeenCalledWith('companies', 'companies-id');
  });

  it('still updates the matched record, with its link, once every create has succeeded', async () => {
    const api = createApi({
      findIdByFilter: vi.fn(async (objectNamePlural: string) => (objectNamePlural === 'people' ? 'existing' : null)),
    });

    expect(await processSubmission({ ...DEFINITION, lists: [NEWSLETTER] }, VALUES, api, MESSAGES)).toEqual({ ok: true });
    expect(api.update).toHaveBeenCalledWith('people', 'existing', expect.objectContaining({ companyId: 'companies-id' }));
    expect(api.create).toHaveBeenCalledWith('messageListMembers', { listId: NEWSLETTER.listId, personId: 'existing' });
  });

  it('respects a box left unticked, also when the list could not be read and the form says always', async () => {
    const api = createApi();

    await processSubmission({ ...DEFINITION, lists: [NEWSLETTER] }, VALUES, api, MESSAGES, { [NEWSLETTER.key]: false });
    expect(api.create).not.toHaveBeenCalledWith('messageListMembers', expect.anything());
  });

  it('logs the status of a failed request, never its address', async () => {
    const failure = Object.assign(new Error('Request to https://crm.example.com/rest/people?filter=emails.primaryEmail[eq]:"ada@example.com" failed'), {
      status: 400,
      url: 'https://crm.example.com/rest/people?filter=emails.primaryEmail[eq]:"ada@example.com"',
    });
    const api = createApi({ findIdByFilter: vi.fn(async () => Promise.reject(failure)) });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await processSubmission(DEFINITION, VALUES, api, MESSAGES);

    const logged = JSON.stringify(log.mock.calls);

    log.mockRestore();
    expect(logged).toContain('400');
    expect(logged).not.toContain('ada@example.com');
    expect(logged).not.toContain('crm.example.com');
  });

  it('describes errors without addresses', () => {
    expect(describeError(Object.assign(new Error('x'), { status: 422, url: 'https://a.example/rest/x' }))).toBe('HTTP 422');
    expect(describeError(new Error('fetch https://a.example/rest/people?filter=a@b.co failed'))).toBe('fetch [address] failed');
    expect(describeError('nope')).toBe('Unknown error');
  });
});

describe('relation defaults in the builder', () => {
  const REGISTRATION = {
    nameSingular: 'registration',
    namePlural: 'registrations',
    labelSingular: 'Registration',
    labelPlural: 'Registrations',
    isSelectable: true,
    fields: [
      field({
        name: 'company',
        type: 'RELATION',
        label: 'Company',
        isNullable: false,
        relationType: 'MANY_TO_ONE',
        joinColumnName: 'companyId',
        relationTargetObjectNameSingular: 'company',
      }),
    ],
  };
  const ID = '0a7c1b4e-6f0d-4a51-9f5e-1d2c3b4a5f60';
  const record: FormRecord = {
    key: 'registration',
    objectNameSingular: 'registration',
    objectNamePlural: 'registrations',
    label: 'Registration',
    mode: 'CREATE',
    fields: [
      {
        name: 'company',
        label: 'Company',
        type: 'RELATION',
        required: true,
        relation: { targetObjectNamePlural: 'companies', joinColumnName: 'companyId' },
        options: [{ value: ID, label: 'Acme' }],
        defaultValue: ID,
        hidden: true,
      },
    ],
  };

  it('keeps the loaded records of a relation, so a required one can be hidden with a default', () => {
    const [kept] = enforceRequiredFields(record, REGISTRATION, [REGISTRATION, COMPANY]).fields;

    expect(kept.options).toEqual([{ value: ID, label: 'Acme' }]);
    expect(kept.hidden).toBe(true);
    expect(parseFormDefinition({ ...DEFINITION, records: [kept && { ...record, fields: [kept] }], links: [] })?.records[0].fields[0].hidden).toBe(true);
  });

  it('adds relation records that arrive late without undoing edits made meanwhile', () => {
    const edited: FormDefinition = {
      ...DEFINITION,
      records: [
        { ...DEFINITION.records[0], label: 'Renamed', fields: [...DEFINITION.records[0].fields, { name: 'company', label: 'Company', type: 'RELATION', required: false }] },
        DEFINITION.records[1],
      ],
    };
    const next = setFieldOptions(edited, 'person', 'company', [{ value: ID, label: 'Acme' }]);

    expect(next.records[0].label).toBe('Renamed');
    expect(next.records[0].fields.map(({ name, options }) => [name, options])).toEqual([
      ['name', undefined],
      ['emails', undefined],
      ['company', [{ value: ID, label: 'Acme' }]],
    ]);
    expect(next.records[1]).toBe(edited.records[1]);
  });
});

describe('opening a form in the builder', () => {
  it('is unsaved when normalization changed the stored definition', () => {
    const opened = openFormDefinition({ ...DEFINITION, links: [] }, 'Contact', [PERSON, COMPANY]);

    expect(opened.definition.records[0].fields.map(({ name }) => name)).toContain('nickname');
    expect(JSON.stringify(opened.definition)).not.toBe(opened.snapshot);
  });

  it('is saved when normalization changed nothing', () => {
    const opened = openFormDefinition({ ...DEFINITION, records: [DEFINITION.records[1]], links: [] }, 'Contact', [PERSON, COMPANY]);

    expect(JSON.stringify(opened.definition)).toBe(opened.snapshot);
  });
});

describe('the total on the page', () => {
  const payment = {
    currencyCode: 'EUR',
    amountFields: [
      { recordKey: 'donation', fieldName: 'amount' },
      { recordKey: 'donation', fieldName: 'fee' },
    ],
    totalFields: [],
    createPayment: false,
    checkout: 'NONE' as const,
    payerRecordKey: null,
    paymentLinks: [],
  };
  const form: FormDefinition = { ...DEFINITION, records: [DONATION], links: [], pickers: [PRODUCTS], payment };

  it('marks the amounts that count and carries the hidden ones, as the server adds them', () => {
    const html = renderFormHtml(form, MESSAGES, 'en', new Map());

    expect(html).toMatch(/<input[^>]*data-field="amount" data-part="amount"[^>]*data-counts/);
    expect(html).not.toMatch(/<input[^>]*data-field="tip" data-part="amount"[^>]*data-counts/);
    expect(html).toContain('data-base="5000000"');
    expect(FORM_PAGE_SCRIPT).toContain('[data-counts]');
    expect(FORM_PAGE_SCRIPT).toContain('dataset.base');
  });

  it('shows the total in the currency of the choices when the form has no payment settings', () => {
    const html = renderFormHtml({ ...form, payment: null }, MESSAGES, 'en', new Map([['picker1', [MUG_USD]]]));

    expect(html).toContain('data-currency="USD"');
    expect(html).not.toMatch(/<input[^>]*data-counts/);
  });
});

describe('choices without payment settings', () => {
  it('accepts prices in any currency and writes them as they are', async () => {
    const api = createApi();
    const definition: FormDefinition = { ...DEFINITION, pickers: [PRODUCTS] };

    expect(
      await processSubmission(definition, VALUES, api, MESSAGES, {}, { pickerChoices: new Map([['picker1', [MUG_USD]]]), picks: { picker1: { mug: '2' } } }),
    ).toEqual({ ok: true });
    expect(api.create).toHaveBeenCalledWith('orderLines', {
      productId: 'mug',
      quantity: 2,
      unitPrice: { amountMicros: 8_000_000, currencyCode: 'USD' },
    });
  });
});

describe('buildEmbedSnippet resizing', () => {
  it('finds its iframe by the window that sent the message, whatever was added to its address', () => {
    const snippet = buildEmbedSnippet('https://acme.example.com/forms/123', 'Contact');

    expect(snippet).toContain('frame.contentWindow === event.source');
    expect(snippet).not.toContain('iframe[src=');
    // A form on Twenty's own domain is sandboxed and sends from the origin "null".
    expect(snippet).not.toContain('event.origin');
  });
});

describe('toFieldValue limits', () => {
  const convert = (type: Parameters<typeof toFieldValue>[0]['type'], raw: unknown, required = false) =>
    toFieldValue({ name: 'f', label: 'F', type, required }, raw);

  it('refuses dates that do not exist', () => {
    expect(convert('DATE', '2024-13-45')).toEqual({ status: 'INVALID', reason: 'invalidDate' });
    expect(convert('DATE', '2025-02-29')).toEqual({ status: 'INVALID', reason: 'invalidDate' });
    expect(convert('DATE', '2024-02-29')).toEqual({ status: 'VALID', value: '2024-02-29' });
  });

  it('refuses numbers and amounts too large to store', () => {
    expect(convert('NUMBER', '1e30')).toEqual({ status: 'INVALID', reason: 'invalidNumber' });
    expect(convert('NUMBER', '-1e30')).toEqual({ status: 'INVALID', reason: 'invalidNumber' });
    expect(convert('NUMBER', '123456789012')).toEqual({ status: 'VALID', value: 123456789012 });
    expect(convert('CURRENCY', { amount: '1e30', currencyCode: 'EUR' })).toEqual({ status: 'INVALID', reason: 'invalidNumber' });
    expect(convert('CURRENCY', { amount: '999999.99', currencyCode: 'EUR' })).toEqual({
      status: 'VALID',
      value: { amountMicros: 999_999_990_000, currencyCode: 'EUR' },
    });
  });

  it('takes only web addresses as links and completes one without a scheme', () => {
    expect(convert('LINKS', 'https://example.com/a?b=1')).toEqual({
      status: 'VALID',
      value: { primaryLinkUrl: 'https://example.com/a?b=1', primaryLinkLabel: '' },
    });
    expect(convert('LINKS', 'example.com/about')).toEqual({
      status: 'VALID',
      value: { primaryLinkUrl: 'https://example.com/about', primaryLinkLabel: '' },
    });
    expect(convert('LINKS', 'javascript:alert(1)')).toEqual({ status: 'INVALID', reason: 'invalidLink' });
    expect(convert('LINKS', 'mailto:ada@example.com')).toEqual({ status: 'INVALID', reason: 'invalidLink' });
    expect(convert('LINKS', 'ftp://example.com')).toEqual({ status: 'INVALID', reason: 'invalidLink' });
    expect(convert('LINKS', 'not a link')).toEqual({ status: 'INVALID', reason: 'invalidLink' });
    expect(MESSAGES.invalidLink).toContain('{label}');
  });

  it('writes an unticked box as false, and still asks for a required one', () => {
    expect(convert('BOOLEAN', false)).toEqual({ status: 'VALID', value: false });
    expect(convert('BOOLEAN', false, true)).toEqual({ status: 'EMPTY' });
    expect(convert('BOOLEAN', undefined)).toEqual({ status: 'EMPTY' });
  });
});

describe('the bot trap', () => {
  it('has a name no browser fills in by itself', () => {
    const html = renderFormHtml(DEFINITION, MESSAGES);

    expect(html).toContain(`<input type="text" name="${HONEYPOT_FIELD_NAME}" tabindex="-1" autocomplete="off">`);
    expect(html).not.toContain('name="website"');
    expect(HONEYPOT_FIELD_NAME).not.toMatch(/website|url|name|mail|phone|address/i);
    expect(FORM_PAGE_SCRIPT).toContain(HONEYPOT_FIELD_NAME);
    expect(FORM_PAGE_SCRIPT).not.toContain('website');
    expect(() => new Function(FORM_PAGE_SCRIPT)).not.toThrow();
  });
});

describe('toPublicFormLocale', () => {
  it('accepts only the languages the form exists in', () => {
    expect(toPublicFormLocale('nl-NL')).toBe('nl-NL');
    expect(toPublicFormLocale('NL-nl')).toBe('nl-NL');
    expect(toPublicFormLocale('en')).toBe('en');
    expect(toPublicFormLocale('xx-YY')).toBeUndefined();
    expect(toPublicFormLocale('x'.repeat(10_000))).toBeUndefined();
    expect(toPublicFormLocale(42)).toBeUndefined();
  });
});
