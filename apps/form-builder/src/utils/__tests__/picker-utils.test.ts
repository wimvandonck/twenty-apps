import { describe, expect, it, vi } from 'vitest';

import { type FormDefinition } from 'src/types/form-definition';
import { type FormPayment } from 'src/types/form-payment';
import { type FormPicker } from 'src/types/form-picker';
import { type PickerChoice } from 'src/types/picker-choice';
import { type RecordApi } from 'src/types/record-api';
import { buildPickerLines } from 'src/utils/build-picker-lines.util';
import { computeTotal } from 'src/utils/compute-total.util';
import { getPublicFormMessages } from 'src/utils/get-public-form-messages.util';
import { loadPickerChoices } from 'src/utils/load-picker-choices.util';
import { parseFormDefinition } from 'src/utils/parse-form-definition.util';
import { processSubmission } from 'src/utils/process-submission.util';
import { renderFormHtml } from 'src/utils/render-form-html.util';

import { DEFINITION, NEWSLETTER } from './fixtures';

const { messages: MESSAGES } = getPublicFormMessages(undefined, undefined);

const TICKETS: FormPicker = {
  key: 'picker1',
  label: 'Tickets',
  required: true,
  single: false,
  maxQuantity: 10,
  source: { objectNamePlural: 'ticketTypes', priceFieldName: 'price', filters: [{ fieldName: 'isAvailable', value: true }] },
  line: {
    objectNamePlural: 'registrations',
    sourceJoinColumnName: 'ticketTypeId',
    quantityFieldName: null,
    unitPriceFieldName: 'amount',
    lineTotalFieldName: null,
    links: [{ joinColumnName: 'attendeeId', recordKey: 'person' }],
    copies: [{ sourceJoinColumnName: 'organizedEventId', lineJoinColumnName: 'organizedEventId' }],
  },
};
const PRODUCTS: FormPicker = {
  ...TICKETS,
  key: 'picker2',
  label: 'Products',
  required: false,
  source: { objectNamePlural: 'products', priceFieldName: 'price', filters: [] },
  line: {
    objectNamePlural: 'orderLines',
    sourceJoinColumnName: 'productId',
    quantityFieldName: 'quantity',
    unitPriceFieldName: 'unitPrice',
    lineTotalFieldName: 'lineTotal',
    links: [],
    copies: [],
  },
};
const choice = (id: string, label: string, euros: number | null, record: Record<string, unknown> = {}): PickerChoice => ({
  id,
  label,
  priceMicros: euros === null ? null : euros * 1_000_000,
  currencyCode: euros === null ? null : 'EUR',
  record,
});
const TICKET_CHOICES = [
  choice('standard', 'Standard', 15, { organizedEventId: 'event-1' }),
  choice('child', 'Child', null, { organizedEventId: 'event-1' }),
];
const eur = (euros: number) => ({ amountMicros: euros * 1_000_000, currencyCode: 'EUR' });

describe('buildPickerLines', () => {
  it('makes one record per unit when the line has no quantity field', () => {
    const result = buildPickerLines(TICKETS, TICKET_CHOICES, { standard: '2', child: '1' }, MESSAGES, 'EUR');

    expect(result.errors).toEqual([]);
    expect(result.totalMicros).toBe(30_000_000);
    expect(result.lines).toEqual([
      { ticketTypeId: 'standard', amount: eur(15), organizedEventId: 'event-1' },
      { ticketTypeId: 'standard', amount: eur(15), organizedEventId: 'event-1' },
      { ticketTypeId: 'child', amount: eur(0), organizedEventId: 'event-1' },
    ]);
  });

  it('makes one record per choice with quantity and totals when it has one', () => {
    const result = buildPickerLines(PRODUCTS, [choice('mug', 'Mug', 8)], { mug: '3' }, MESSAGES, 'EUR');

    expect(result.lines).toEqual([{ productId: 'mug', quantity: 3, unitPrice: eur(8), lineTotal: eur(24) }]);
    expect(result.totalMicros).toBe(24_000_000);
  });

  it('refuses unknown choices, bad or too large quantities and a required picker left empty', () => {
    expect(buildPickerLines(TICKETS, TICKET_CHOICES, { other: '1' }, MESSAGES, 'EUR').errors).toHaveLength(1);
    expect(buildPickerLines(TICKETS, TICKET_CHOICES, { standard: '-1' }, MESSAGES, 'EUR').errors).toHaveLength(1);
    expect(buildPickerLines(TICKETS, TICKET_CHOICES, { standard: '1.5' }, MESSAGES, 'EUR').errors).toHaveLength(1);
    expect(buildPickerLines(TICKETS, TICKET_CHOICES, { standard: '11' }, MESSAGES, 'EUR').errors).toHaveLength(1);
    expect(buildPickerLines(TICKETS, TICKET_CHOICES, {}, MESSAGES, 'EUR').errors).toEqual(['Tickets is required']);
    expect(buildPickerLines({ ...TICKETS, required: false }, TICKET_CHOICES, { standard: '0' }, MESSAGES, 'EUR').errors).toEqual([]);
  });

  it('takes one choice without a quantity in single mode', () => {
    const single = { ...TICKETS, single: true };

    expect(buildPickerLines(single, TICKET_CHOICES, { choice: 'standard' }, MESSAGES, 'EUR').lines).toHaveLength(1);
    expect(buildPickerLines(single, TICKET_CHOICES, { choice: 'nope' }, MESSAGES, 'EUR').errors).toHaveLength(1);
  });

  it('refuses more lines than one submission may create', () => {
    const many = { ...TICKETS, maxQuantity: 100 };

    expect(buildPickerLines(many, TICKET_CHOICES, { standard: '51' }, MESSAGES, 'EUR').errors).toEqual([
      MESSAGES.tooMany.replace('{max}', '50'),
    ]);
    expect(buildPickerLines(many, TICKET_CHOICES, { standard: '50' }, MESSAGES, 'EUR').lines).toHaveLength(50);
  });

  it('refuses a price in another currency', () => {
    const usd = [{ ...TICKET_CHOICES[0], currencyCode: 'USD' }];

    expect(buildPickerLines(TICKETS, usd, { standard: '1' }, MESSAGES, 'EUR').errors).toEqual([MESSAGES.misconfigured]);
  });
});

describe('computeTotal', () => {
  const payment: FormPayment = {
    currencyCode: 'EUR',
    amountFields: [{ recordKey: 'donation', fieldName: 'amount' }],
    totalFields: [],
    createPayment: true,
    checkout: 'NONE',
    payerRecordKey: 'person',
    paymentLinks: [],
  };

  it('adds the pickers and the amounts the visitor entered', () => {
    expect(computeTotal(payment, { donation: { amount: eur(20) } }, 30_000_000, MESSAGES)).toEqual({ totalMicros: 50_000_000, errors: [] });
  });

  it('refuses negative amounts and other currencies', () => {
    expect(computeTotal(payment, { donation: { amount: eur(-5) } }, 0, MESSAGES).errors).toHaveLength(1);
    expect(
      computeTotal(payment, { donation: { amount: { amountMicros: 1, currencyCode: 'USD' } } }, 0, MESSAGES).errors,
    ).toHaveLength(1);
  });
});

const SHOP: FormDefinition = {
  ...DEFINITION,
  records: [DEFINITION.records[0], { key: 'order', objectNameSingular: 'order', objectNamePlural: 'orders', label: 'Order', mode: 'CREATE', fields: [] }],
  links: [],
  pickers: [{ ...PRODUCTS, line: { ...PRODUCTS.line, links: [{ joinColumnName: 'orderId', recordKey: 'order' }] } }],
  payment: {
    currencyCode: 'EUR',
    amountFields: [],
    totalFields: [{ recordKey: 'order', fieldName: 'total' }],
    createPayment: true,
    checkout: 'NONE',
    payerRecordKey: 'person',
    paymentLinks: [{ recordKey: 'order', joinColumnName: 'paymentId' }],
  },
};
const VALUES = { person: { name: { firstName: 'Ada', lastName: 'Lovelace' }, emails: 'ada@example.com' } };

const createApi = (overrides: Partial<RecordApi> = {}): RecordApi => ({
  findIdByFilter: vi.fn(async () => null),
  read: vi.fn(async () => ({})),
  create: vi.fn(async (objectNamePlural: string) => `${objectNamePlural}-id`),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  ...overrides,
});

describe('a shop submission', () => {
  const choices = new Map([['picker2', [choice('mug', 'Mug', 8)]]]);

  it('writes the order with its total, the lines and an open payment linked to the order', async () => {
    const api = createApi();

    expect(
      await processSubmission(SHOP, VALUES, api, MESSAGES, {}, { pickerChoices: choices, picks: { picker2: { mug: '2' } } }),
    ).toEqual({ ok: true, paymentId: 'payments-id', totalMicros: 16_000_000 });
    expect(api.create).toHaveBeenCalledWith('orders', { total: eur(16) });
    expect(api.create).toHaveBeenCalledWith('orderLines', {
      productId: 'mug',
      quantity: 2,
      unitPrice: eur(8),
      lineTotal: eur(16),
      orderId: 'orders-id',
    });
    expect(api.create).toHaveBeenCalledWith('payments', {
      name: SHOP.title || 'Form payment',
      amount: eur(16),
      status: 'OPEN',
      payerId: 'people-id',
    });
    expect(api.update).toHaveBeenCalledWith('orders', 'orders-id', { paymentId: 'payments-id' });
  });

  it('refuses a submission whose pickers together make too many lines, before writing', async () => {
    const api = createApi();
    const two = { ...SHOP, pickers: [SHOP.pickers[0], { ...SHOP.pickers[0], key: 'picker3', maxQuantity: 100, line: { ...SHOP.pickers[0].line, quantityFieldName: null } }] };
    const many = new Map([
      ['picker2', [choice('mug', 'Mug', 8)]],
      ['picker3', [choice('mug', 'Mug', 8)]],
    ]);

    expect(
      await processSubmission(two, VALUES, api, MESSAGES, {}, { pickerChoices: many, picks: { picker2: { mug: '1' }, picker3: { mug: '50' } } }),
    ).toMatchObject({ ok: false, status: 422 });
    expect(api.create).not.toHaveBeenCalled();
  });

  it('creates no payment for a free submission', async () => {
    const api = createApi();
    const free = new Map([['picker2', [choice('flyer', 'Flyer', null)]]]);

    expect(await processSubmission(SHOP, VALUES, api, MESSAGES, {}, { pickerChoices: free, picks: { picker2: { flyer: '1' } } })).toEqual({
      ok: true,
    });
    expect(api.create).not.toHaveBeenCalledWith('payments', expect.anything());
  });

  it('removes the lines and the payment again when a write fails', async () => {
    const api = createApi({
      create: vi.fn(async (objectNamePlural: string) => {
        if (objectNamePlural === 'messageListMembers') throw new Error('down');

        return `${objectNamePlural}-id`;
      }),
    });

    expect(
      await processSubmission({ ...SHOP, lists: [NEWSLETTER] }, VALUES, api, MESSAGES, {}, { pickerChoices: choices, picks: { picker2: { mug: '1' } } }),
    ).toMatchObject({ ok: false, status: 500 });
    expect(api.remove).toHaveBeenCalledWith('payments', 'payments-id');
    expect(api.remove).toHaveBeenCalledWith('orderLines', 'orderLines-id');
  });
});

describe('pickers in the definition and on the page', () => {
  it('keeps valid pickers and payment settings', () => {
    const parsed = parseFormDefinition(SHOP);

    expect(parsed?.pickers).toEqual(SHOP.pickers);
    expect(parsed?.payment).toEqual(SHOP.payment);
  });

  it('drops totals and payment links on records matched to an existing one', () => {
    const parsed = parseFormDefinition({
      ...SHOP,
      payment: {
        ...SHOP.payment,
        totalFields: [...(SHOP.payment?.totalFields ?? []), { recordKey: 'person', fieldName: 'total' }],
        paymentLinks: [...(SHOP.payment?.paymentLinks ?? []), { recordKey: 'person', joinColumnName: 'paymentId' }],
      },
    });

    expect(parsed?.payment?.totalFields).toEqual(SHOP.payment?.totalFields);
    expect(parsed?.payment?.paymentLinks).toEqual(SHOP.payment?.paymentLinks);
  });

  it('rejects a picker that links to a record the form does not have', () => {
    const broken = { ...SHOP.pickers[0], line: { ...SHOP.pickers[0].line, links: [{ joinColumnName: 'orderId', recordKey: 'nope' }] } };

    expect(parseFormDefinition({ ...SHOP, pickers: [broken] })).toBeNull();
  });

  it('shows each choice with its price and a quantity, and the total', () => {
    const html = renderFormHtml(SHOP, MESSAGES, 'en', new Map([['picker2', [choice('mug', 'Mug <big>', 8)]]]));

    expect(html).toContain('Mug &lt;big&gt;');
    expect(html).toMatch(/<input[^>]*type="number"[^>]*data-picker="picker2"[^>]*data-choice="mug"[^>]*data-price="8000000"/);
    expect(html).toContain('data-total');
  });
});

describe('loadPickerChoices', () => {
  const form = (currencyCode: string): FormDefinition => ({ ...SHOP, payment: { ...(SHOP.payment as FormPayment), currencyCode } });
  const load = (records: Array<Record<string, unknown>>, currencyCode = 'EUR') =>
    loadPickerChoices(form(currencyCode), vi.fn(async () => records.map((record) => ({ ...record })) as never));

  it('reads prices, also when they come back as text, and treats a missing price as free', async () => {
    const choices = (
      await load([
        { id: 'a', name: 'A', price: { amountMicros: 8_000_000, currencyCode: 'EUR' } },
        { id: 'b', name: 'B', price: { amountMicros: '5000000', currencyCode: 'EUR' } },
        { id: 'c', name: 'C', price: { amountMicros: null, currencyCode: null } },
      ])
    ).get('picker2');

    expect(choices?.map(({ id, priceMicros }) => [id, priceMicros])).toEqual([
      ['a', 8_000_000],
      ['b', 5_000_000],
      ['c', null],
    ]);
  });

  it('leaves out choices whose price cannot be read or is in another currency, instead of offering them for free', async () => {
    const choices = (
      await load([
        { id: 'a', name: 'A', price: { amountMicros: 'abc', currencyCode: 'EUR' } },
        { id: 'b', name: 'B', price: { amountMicros: 1_000_000, currencyCode: 'USD' } },
        { id: 'c', name: 'C', price: { amountMicros: 1_000_000, currencyCode: 'EUR' } },
      ])
    ).get('picker2');

    expect(choices?.map(({ id }) => id)).toEqual(['c']);
  });
});
