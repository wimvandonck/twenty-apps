import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HONEYPOT_FIELD_NAME } from 'src/constants/honeypot-field-name';
import submitForm from 'src/logic-functions/submit-form';
import { fetchEmailTypes } from 'src/twenty-client/fetch-email-types';
import { fetchLists } from 'src/twenty-client/fetch-lists';
import { fetchPublishedForm } from 'src/twenty-client/fetch-published-form';
import { processSubmission } from 'src/utils/process-submission.util';
import { startOnlinePayment } from 'src/utils/start-online-payment.util';
import { DEFINITION, NEWSLETTER, NEWSLETTER_CONSENT } from 'src/utils/__tests__/fixtures';

const store = vi.hoisted(() => new Map<string, unknown>());

vi.mock('twenty-sdk/logic-function', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  kv: { get: async (key: string) => store.get(key) ?? null, set: async (key: string, value: unknown) => void store.set(key, value) },
}));
vi.mock('src/twenty-client/fetch-lists', () => ({ fetchLists: vi.fn(async () => null) }));
vi.mock('src/twenty-client/fetch-email-types', () => ({ fetchEmailTypes: vi.fn(async () => null) }));
vi.mock('twenty-client-sdk/rest', () => ({
  RestApiClient: class {},
  RestApiClientError: class extends Error {},
}));
vi.mock('src/twenty-client/fetch-published-form', () => ({ fetchPublishedForm: vi.fn() }));
vi.mock('src/utils/load-relation-options.util', () => ({ loadRelationOptions: vi.fn(async (definition: unknown) => definition) }));
vi.mock('src/utils/add-chosen-relations.util', () => ({ addChosenRelations: vi.fn(async (definition: unknown) => definition) }));
vi.mock('src/utils/load-picker-choices.util', () => ({ loadPickerChoices: vi.fn(async () => new Map()) }));
vi.mock('src/utils/process-submission.util', () => ({ processSubmission: vi.fn() }));
vi.mock('src/utils/start-online-payment.util', () => ({ startOnlinePayment: vi.fn(async () => null) }));

const post = async (body: Record<string, unknown>, headers: Record<string, string> = {}) => {
  const response = await submitForm.config.handler(
    { body, headers, pathParameters: { formId: '0a7c1b4e-6f0d-4a51-9f5e-1d2c3b4a5f60' } } as never,
    {} as never,
  );

  const { status, body: text } = response as unknown as { status: number; body: string };

  return { status, body: JSON.parse(text) };
};

describe('submit-form', () => {
  beforeEach(() => {
    store.clear();
    vi.mocked(fetchPublishedForm).mockReset().mockResolvedValue(DEFINITION);
    vi.mocked(processSubmission).mockReset().mockResolvedValue({ ok: true, paymentId: 'payment-id', totalMicros: 1 });
    vi.mocked(startOnlinePayment).mockClear();
  });

  it('answers a bot that filled the trap before reading anything from Twenty', async () => {
    expect(await post({ [HONEYPOT_FIELD_NAME]: 'spam' })).toEqual({ status: 200, body: { ok: true } });
    expect(fetchPublishedForm).not.toHaveBeenCalled();
    expect(processSubmission).not.toHaveBeenCalled();
  });

  it('passes on the language only when the form exists in it', async () => {
    await post({ language: 'nl-NL' });

    expect(vi.mocked(processSubmission).mock.calls[0][5]).toMatchObject({ language: 'nl-NL' });
    expect(vi.mocked(startOnlinePayment).mock.calls[0][3]).toBe('nl-NL');

    await post({ language: `nl-NL${'x'.repeat(5000)}` });

    expect(vi.mocked(processSubmission).mock.calls[1][5]?.language).toBeUndefined();
    expect(vi.mocked(startOnlinePayment).mock.calls[1][3]).toBeUndefined();
  });

  it('refuses one visitor after too many submissions, and lets another one through', async () => {
    for (let index = 0; index < 20; index += 1) {
      expect((await post({}, { 'x-forwarded-for': '203.0.113.1' })).status).toBe(200);
    }

    const refused = await post({ language: 'nl-NL' }, { 'x-forwarded-for': '203.0.113.1, 10.0.0.1' });

    expect(refused).toEqual({
      status: 429,
      body: { ok: false, errors: ['Dit formulier is in korte tijd te vaak verstuurd. Probeer het over tien minuten opnieuw.'] },
    });
    expect(processSubmission).toHaveBeenCalledTimes(20);
    expect((await post({}, { 'x-forwarded-for': '203.0.113.2' })).status).toBe(200);
  });

  it('does not close the form for everyone after many attempts with mistakes, only after many submissions', async () => {
    const send = async (count: number) => {
      for (let index = 0; index < count; index += 1) {
        await post({}, { 'x-forwarded-for': `198.51.100.${index}` });
      }

      return (await post({}, { 'x-forwarded-for': '203.0.113.9' })).status;
    };

    vi.mocked(processSubmission).mockResolvedValue({ ok: false, status: 422, errors: ['Required'] });
    expect(await send(210)).toBe(422);

    vi.mocked(processSubmission).mockResolvedValue({ ok: true, paymentId: 'payment-id', totalMicros: 1 });
    expect(await send(210)).toBe(429);
  });

  it('asks consent for a list that got a required email type after the form was saved', async () => {
    const emailTypeId = NEWSLETTER_CONSENT.emailTypeId;

    vi.mocked(fetchPublishedForm).mockResolvedValue({ ...DEFINITION, lists: [NEWSLETTER] });
    vi.mocked(fetchLists).mockResolvedValueOnce([{ id: NEWSLETTER.listId, name: 'Newsletter', requiredEmailTypeId: emailTypeId }]);
    vi.mocked(fetchEmailTypes).mockResolvedValueOnce([{ id: emailTypeId, name: 'Newsletter', consentText: '' }]);
    await post({});

    expect(vi.mocked(processSubmission).mock.calls[0][0].lists).toEqual([{ ...NEWSLETTER, optIn: true, emailTypeId }]);
  });

  it('answers in the visitor\'s language when Twenty cannot be read, and writes nothing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    vi.mocked(fetchPublishedForm).mockRejectedValueOnce(new Error('down'));
    expect(await post({ language: 'nl-NL' })).toMatchObject({ status: 503, body: { ok: false } });

    vi.mocked(fetchPublishedForm).mockResolvedValue({ ...DEFINITION, consents: [NEWSLETTER_CONSENT] });
    vi.mocked(fetchEmailTypes).mockRejectedValueOnce(new Error('down'));
    expect((await post({})).status).toBe(503);
    expect(processSubmission).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it('no longer asks consent for an email type that is gone', async () => {
    vi.mocked(fetchPublishedForm).mockResolvedValue({ ...DEFINITION, consents: [NEWSLETTER_CONSENT] });
    vi.mocked(fetchEmailTypes).mockResolvedValueOnce([{ id: 'other', name: 'Other', consentText: '' }]);
    await post({});

    expect(vi.mocked(processSubmission).mock.calls[0][0].consents).toEqual([]);
  });

  it('tells the visitor when the submission is saved but the payment could not start', async () => {
    vi.mocked(fetchPublishedForm).mockResolvedValue({
      ...DEFINITION,
      payment: {
        currencyCode: 'EUR', amountFields: [], totalFields: [], createPayment: true, checkout: 'STRIPE', payerRecordKey: null, paymentLinks: [],
      },
    });

    expect((await post({})).body).toEqual({ ok: true, notice: expect.stringContaining('online payment could not be started') });
  });
});
