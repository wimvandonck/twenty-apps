import { describe, expect, it, vi } from 'vitest';

import { createPatientRecordApi } from 'src/twenty-client/create-patient-record-api';
import { type FormDefinition } from 'src/types/form-definition';
import { type FormPicker } from 'src/types/form-picker';
import { type ObjectMetadata } from 'src/types/object-metadata';
import { type RecordApi } from 'src/types/record-api';
import { addPickerToDefinition, addRecordToDefinition } from 'src/utils/add-to-definition.util';
import { getPublicFormMessages } from 'src/utils/get-public-form-messages.util';
import { openFormDefinition } from 'src/utils/open-form-definition.util';
import { parseFormDefinition } from 'src/utils/parse-form-definition.util';
import { processSubmission } from 'src/utils/process-submission.util';
import { renderFormHtml } from 'src/utils/render-form-html.util';
import { suggestPicker } from 'src/utils/suggest-picker.util';
import { toFieldValue } from 'src/utils/to-field-value.util';

import { DEFINITION, NEWSLETTER, NEWSLETTER_CONSENT, PERSON, field } from './fixtures';

const { messages: MESSAGES } = getPublicFormMessages(undefined, undefined);
const [PERSON_RECORD, COMPANY_RECORD] = DEFINITION.records;
const PHONE_FIELD = { name: 'phones', label: 'Phone', type: 'PHONES' as const, required: false };
const VALUES = { person: { name: { firstName: 'Ada', lastName: 'Lovelace' }, emails: 'ada@example.com' }, company: { name: 'Engines' } };

const createApi = (overrides: Partial<RecordApi> = {}): RecordApi => ({
  findIdByFilter: vi.fn(async () => null),
  read: vi.fn(async () => ({})),
  create: vi.fn(async (objectNamePlural: string) => `${objectNamePlural}-id`),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  ...overrides,
});

const relation = (target: string, joinColumnName: string) =>
  field({ name: target, type: 'RELATION', relationType: 'MANY_TO_ONE', relationTargetObjectNameSingular: target, joinColumnName });
const object = (nameSingular: string, fields: ObjectMetadata['fields']): ObjectMetadata => ({
  nameSingular,
  namePlural: `${nameSingular}s`,
  labelSingular: nameSingular,
  labelPlural: `${nameSingular}s`,
  isSelectable: true,
  fields,
});
const TICKET = object('ticketType', [field({ name: 'price', type: 'CURRENCY' })]);
const ORDER = object('order', [field({ name: 'total', type: 'CURRENCY' }), relation('payment', 'paymentId')]);
const REGISTRATION = object('registration', [
  relation('ticketType', 'ticketTypeId'),
  relation('order', 'orderId'),
  relation('person', 'personId'),
  relation('payment', 'paymentId'),
]);
const OBJECTS = [PERSON, TICKET, ORDER, REGISTRATION];
const ORDER_RECORD = { key: 'order', objectNameSingular: 'order', objectNamePlural: 'orders', label: 'Order', mode: 'CREATE' as const, fields: [] };
const PICKER = suggestPicker('picker1', TICKET, REGISTRATION, [PERSON_RECORD]) as FormPicker;
const PAYMENT: NonNullable<FormDefinition['payment']> = {
  currencyCode: 'EUR',
  amountFields: [],
  totalFields: [],
  createPayment: true,
  checkout: 'STRIPE',
  payerRecordKey: null,
  paymentLinks: [],
};

describe('phone numbers', () => {
  const phone = (text: string) => toFieldValue(PHONE_FIELD, text);

  it('takes numbers the way people type them, with the country Twenty needs', () => {
    expect(phone('0470 12 34 56')).toEqual({ status: 'VALID', value: { primaryPhoneNumber: '0470 12 34 56', primaryPhoneCountryCode: 'BE' } });
    expect(phone('03/123.45.67')).toMatchObject({ value: { primaryPhoneCountryCode: 'BE' } });
    expect(phone('0032 470 12 34 56')).toEqual({ status: 'VALID', value: { primaryPhoneNumber: '+32 470 12 34 56' } });
    expect(phone('+31 6 12345678')).toEqual({ status: 'VALID', value: { primaryPhoneNumber: '+31 6 12345678' } });
  });

  it('refuses what is no phone number, before anything is written', () => {
    for (const text of ['call me', '12', '0470 12 34 56 (mum)', '++32 470 12 34 56', '+']) {
      expect(phone(text)).toEqual({ status: 'INVALID', reason: 'invalidPhone' });
    }
  });

  it('names the field when Twenty refuses the number itself', async () => {
    const refusal = Object.assign(new Error('refused'), { status: 400, body: { messages: ['Provided phone number is invalid 0470'] } });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const definition = { ...DEFINITION, records: [{ ...PERSON_RECORD, fields: [...PERSON_RECORD.fields, PHONE_FIELD] }, COMPANY_RECORD] };
    const api = createApi({ create: vi.fn(async (name: string) => (name === 'people' ? Promise.reject(refusal) : `${name}-id`)) });
    const result = await processSubmission(definition, { ...VALUES, person: { ...VALUES.person, phones: '0470 12 34 5' } }, api, MESSAGES);

    log.mockRestore();
    expect(result).toEqual({ ok: false, status: 422, hasWritten: true, errors: ['Phone must be a phone number, such as +32 470 12 34 56'] });
    expect(api.remove).toHaveBeenCalledWith('companies', 'companies-id');
  });
});

describe('the order of a submission', () => {
  const definition: FormDefinition = {
    ...DEFINITION,
    links: [],
    records: [PERSON_RECORD, ORDER_RECORD],
    pickers: [PICKER],
    payment: { ...PAYMENT, payerRecordKey: 'person', paymentLinks: [{ pickerKey: 'picker1', joinColumnName: 'paymentId' }] },
  };
  const options = {
    pickerChoices: new Map([['picker1', [{ id: 'adult', label: 'Adult', priceMicros: 5_000_000, currencyCode: 'EUR', record: {} }]]]),
    picks: { picker1: { adult: '3' } },
  };

  it('writes each ticket once, with its payment', async () => {
    const api = createApi();

    expect(await processSubmission(definition, VALUES, api, MESSAGES, {}, options)).toMatchObject({ ok: true, paymentId: 'payments-id' });
    expect(vi.mocked(api.create).mock.calls.filter(([name]) => name === 'registrations')).toHaveLength(3);
    expect(api.create).toHaveBeenCalledWith('registrations', expect.objectContaining({ paymentId: 'payments-id' }));
    expect(api.update).not.toHaveBeenCalled();
  });

  it('asks for consent only when everything is written', async () => {
    const record = vi.fn(async () => undefined);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = createApi({ findIdByFilter: vi.fn(async (name: string) => (name === 'people' ? 'ada' : null)), update: vi.fn(async () => Promise.reject(new Error('refused'))) });
    const result = await processSubmission({ ...DEFINITION, consents: [NEWSLETTER_CONSENT] }, VALUES, api, MESSAGES, {}, {
      consents: { [NEWSLETTER_CONSENT.key]: true },
      consentApi: { record },
    });

    log.mockRestore();
    expect(result.ok).toBe(false);
    expect(record).not.toHaveBeenCalled();
  });

  it('says so when the payer was found by something else than an email address', async () => {
    const api = createApi({ findIdByFilter: vi.fn(async (name: string) => (name === 'people' ? 'ada' : null)) });
    const nickname = { name: 'nickname', label: 'Nickname', type: 'TEXT' as const, required: true };
    const byNickname = { ...PERSON_RECORD, matchFieldName: 'nickname', fields: [...PERSON_RECORD.fields, nickname] };
    const values = { person: { ...VALUES.person, nickname: 'ada' } };

    expect(await processSubmission({ ...definition, records: [byNickname, ORDER_RECORD] }, values, api, MESSAGES, {}, options)).toMatchObject({
      isPayerUnproven: true,
    });
    expect(await processSubmission(definition, VALUES, api, MESSAGES, {}, options)).not.toHaveProperty('isPayerUnproven');
  });
});

describe('the limit on requests', () => {
  const limited = Object.assign(new Error('limit'), { status: 429 });

  it('is waited for, and longest when undoing', async () => {
    let now = 0;
    const patience = { stopWaitingAt: 5_000, clock: () => now, sleep: async (ms: number) => void (now += ms) };
    const until = (time: number) => async () => {
      if (now < time) throw limited;
    };
    const api = createPatientRecordApi(createApi({ update: until(3_000), create: async () => Promise.reject(limited) }), patience);

    await api.update('orders', 'a', {});
    await expect(api.create('orders', {})).rejects.toBe(limited);
    expect(now).toBe(3_000);
  });

  it('is the only refusal that is tried again', async () => {
    const update = vi.fn(async () => Promise.reject(new Error('refused')));

    await expect(createPatientRecordApi(createApi({ update }), { stopWaitingAt: Infinity }).update('orders', 'a', {})).rejects.toThrow('refused');
    expect(update).toHaveBeenCalledTimes(1);
  });
});

describe('adding to a form that has a total already', () => {
  it('links new choices to the payment', () => {
    expect(addPickerToDefinition({ ...DEFINITION, payment: PAYMENT }, PICKER, OBJECTS).payment?.paymentLinks).toEqual([
      { pickerKey: 'picker1', joinColumnName: 'paymentId' },
    ]);
  });

  it('links a new record to the payment, gives it the total and lets the choices point at it', () => {
    const added = addRecordToDefinition({ ...DEFINITION, pickers: [PICKER], payment: PAYMENT }, ORDER_RECORD, OBJECTS);

    expect(added.payment).toMatchObject({
      totalFields: [{ recordKey: 'order', fieldName: 'total' }],
      paymentLinks: [{ recordKey: 'order', joinColumnName: 'paymentId' }],
    });
    expect(added.pickers[0].line.links).toEqual([...PICKER.line.links, { joinColumnName: 'orderId', recordKey: 'order' }]);
  });

  it('leaves a total chosen by hand and a form without one alone', () => {
    const totalFields = [{ recordKey: 'person', fieldName: 'spent' }];

    expect(addRecordToDefinition({ ...DEFINITION, payment: { ...PAYMENT, totalFields } }, ORDER_RECORD, OBJECTS).payment?.totalFields).toEqual(totalFields);
    expect(addRecordToDefinition(DEFINITION, ORDER_RECORD, OBJECTS).payment).toBeNull();
  });
});

describe('a form without records', () => {
  const empty = { ...DEFINITION, records: [], links: [], description: 'Written first' };

  it('keeps its texts in the builder and stays closed to visitors', () => {
    expect(parseFormDefinition(empty)).toBeNull();
    expect(openFormDefinition(empty, 'Form', OBJECTS)).toMatchObject({ definition: { description: 'Written first' }, isUnreadable: false });
  });

  it('warns about a stored definition it cannot read, not about a new form', () => {
    expect(openFormDefinition({ records: 'broken' }, 'Form', OBJECTS).isUnreadable).toBe(true);
    expect(openFormDefinition(null, 'Form', OBJECTS).isUnreadable).toBe(false);
    expect(openFormDefinition({}, 'Form', OBJECTS).isUnreadable).toBe(false);
  });
});

describe('the page', () => {
  it('never ticks a box that asks for consent', () => {
    const list = { ...NEWSLETTER, optIn: true, checked: true };
    const box = (html: string) => /<input[^>]*data-list[^>]*>/.exec(html)?.[0];

    expect(box(renderFormHtml({ ...DEFINITION, lists: [{ ...list, emailTypeId: null }] }, MESSAGES))).toContain('checked');
    expect(box(renderFormHtml({ ...DEFINITION, lists: [{ ...list, emailTypeId: 'x' }] }, MESSAGES))).not.toContain('checked');
  });

  it('starts an amount that counts in the currency of the total', () => {
    const amount = { name: 'amount', label: 'Amount', type: 'CURRENCY' as const, required: false };
    const definition = {
      ...DEFINITION,
      records: [{ ...PERSON_RECORD, fields: [amount] }],
      links: [],
      payment: { ...PAYMENT, currencyCode: 'GBP', amountFields: [{ recordKey: 'person', fieldName: 'amount' }] },
    };

    expect(renderFormHtml(definition, MESSAGES)).toContain('<option value="GBP" selected>');
  });
});
