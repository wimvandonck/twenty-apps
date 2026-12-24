import { describe, expect, it, vi } from 'vitest';

import { type RecordApi } from 'src/types/record-api';
import { type RestApiClient } from 'twenty-client-sdk/rest';
import { createPatientReader } from 'src/twenty-client/create-patient-reader';
import { applyEmailTypes } from 'src/utils/apply-email-types.util';
import { buildDuplicateFilters } from 'src/utils/build-duplicate-filters.util';
import { getPublicFormMessages } from 'src/utils/get-public-form-messages.util';
import { processSubmission } from 'src/utils/process-submission.util';
import { startOnlinePayment } from 'src/utils/start-online-payment.util';
import { toFieldValue } from 'src/utils/to-field-value.util';

import { DEFINITION, NEWSLETTER, NEWSLETTER_CONSENT } from './fixtures';

const { messages: MESSAGES } = getPublicFormMessages(undefined, undefined);
const VALUES = {
  person: { name: { firstName: 'Mallory', lastName: 'Evil' }, emails: 'ada@example.com' },
  company: { name: 'Evil Corp' },
};
const [PERSON_RECORD, COMPANY_RECORD] = DEFINITION.records;
const ALWAYS_CREATE = { ...DEFINITION, records: [{ ...PERSON_RECORD, mode: 'CREATE' as const }, COMPANY_RECORD] };

const refusal = (message: string) => Object.assign(new Error('refused'), { status: 400, body: { messages: [message] } });
const DUPLICATE = refusal('A duplicate entry was detected: unique constraint person.IDX_UNIQUE_1 was violated');

const createApi = (overrides: Partial<RecordApi> = {}): RecordApi => ({
  findIdByFilter: vi.fn(async () => 'ada'),
  read: vi.fn(async () => ({ id: 'ada', name: { firstName: 'Ada', lastName: 'Lovelace' }, emails: { primaryEmail: 'ada@example.com' }, companyId: null })),
  create: vi.fn(async (objectNamePlural: string) => {
    if (objectNamePlural === 'people') throw DUPLICATE;

    return `${objectNamePlural}-id`;
  }),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  ...overrides,
});
const silently = async <T>(run: () => Promise<T>) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  try {
    return await run();
  } finally {
    log.mockRestore();
  }
};

describe('a form that always creates, for someone Twenty knows already', () => {
  it('uses the known person and fills only what is empty', async () => {
    const api = createApi();

    expect(await processSubmission(ALWAYS_CREATE, VALUES, api, MESSAGES)).toEqual({ ok: true });
    expect(api.findIdByFilter).toHaveBeenCalledWith('people', 'emails.primaryEmail[eq]:"ada@example.com"');
    expect(api.update).toHaveBeenCalledExactlyOnceWith('people', 'ada', { companyId: 'companies-id' });
  });

  it('fails when the known record cannot be found, and undoes the rest', async () => {
    const api = createApi({ findIdByFilter: vi.fn(async () => null) });

    expect(await silently(() => processSubmission(ALWAYS_CREATE, VALUES, api, MESSAGES))).toMatchObject({ ok: false, status: 500 });
    expect(api.remove).toHaveBeenCalledWith('companies', 'companies-id');
  });

  it('does not treat another refusal as a match', async () => {
    const api = createApi({ create: vi.fn(async () => Promise.reject(refusal('Invalid string value \'x\' for email field "emails"'))) });

    expect(await silently(() => processSubmission(ALWAYS_CREATE, VALUES, api, MESSAGES))).toMatchObject({
      status: 422,
      errors: [expect.stringContaining('email')],
    });
    expect(api.findIdByFilter).not.toHaveBeenCalled();
  });

  it('leaves out an address that belongs to another record when it fills in a match', async () => {
    const update = vi.fn(async (_name: string, _id: string, data: Record<string, unknown>) => {
      if ('emails' in data) throw DUPLICATE;
    });
    const api = createApi({
      create: vi.fn(async (name: string) => `${name}-id`),
      read: vi.fn(async () => ({ id: 'ada', name: { firstName: '', lastName: '' }, emails: null, companyId: 'x' })),
      update,
    });

    expect(await processSubmission(DEFINITION, VALUES, api, MESSAGES)).toEqual({ ok: true });
    expect(update).toHaveBeenLastCalledWith('people', 'ada', { name: VALUES.person.name });
  });
});

describe('buildDuplicateFilters', () => {
  const field = (name: string, type: 'EMAILS' | 'LINKS') => ({ name, type, label: name, required: false });
  const record = { ...COMPANY_RECORD, fields: [field('domainName', 'LINKS'), field('emails', 'EMAILS')] };

  it('looks for the email first, and for a domain in every way it can be stored', () => {
    const data = { domainName: { primaryLinkUrl: 'https://acme.org/' }, emails: { primaryEmail: 'info@acme.org' } };

    expect(buildDuplicateFilters(record, data)).toEqual([
      { type: 'EMAILS', filter: 'emails.primaryEmail[eq]:"info@acme.org"' },
      { type: 'LINKS', filter: 'domainName.primaryLinkUrl[in]:["https://acme.org/","https://acme.org","acme.org"]' },
    ]);
  });

  it('does not take a page for its whole site, or a quote into the filter', () => {
    expect(buildDuplicateFilters(record, { domainName: { primaryLinkUrl: 'https://social.org/acme' } })[0].filter).not.toContain('"social.org"');
    expect(buildDuplicateFilters(record, { domainName: { primaryLinkUrl: 'https://a.org/"x' } })).toEqual([]);
  });
});

describe('applyEmailTypes', () => {
  const list = { ...NEWSLETTER, emailTypeId: NEWSLETTER_CONSENT.emailTypeId };
  const definition = { ...DEFINITION, consents: [NEWSLETTER_CONSENT], lists: [list, { ...NEWSLETTER, emailTypeId: null }] };

  it('keeps the boxes of email types that exist', () => {
    expect(applyEmailTypes(definition, [{ id: NEWSLETTER_CONSENT.emailTypeId, name: 'N', consentText: '' }])).toEqual(definition);
  });

  it('drops the boxes when the type or the Consents app is gone', () => {
    for (const emailTypes of [[], null]) {
      const current = applyEmailTypes(definition, emailTypes);

      expect(current.consents).toEqual([]);
      expect(current.lists).toHaveLength(1);
    }
  });
});

describe('createPatientReader', () => {
  it('waits for the rate limit, and gives up when its time is over', async () => {
    let time = 0;
    const busy = Object.assign(new Error('busy'), { status: 429 });
    const get = vi.fn().mockRejectedValueOnce(busy).mockResolvedValueOnce('ok').mockRejectedValue(busy);
    const reader = createPatientReader({ get } as unknown as RestApiClient, {
      stopWaitingAt: 5_000,
      clock: () => time,
      sleep: async (ms) => void (time += ms),
    });

    expect(await reader.get('/rest/forms/1')).toBe('ok');
    await expect(reader.get('/rest/forms/1')).rejects.toBe(busy);
  });
});

describe('startOnlinePayment', () => {
  it('gives up on a checkout that does not answer', async () => {
    const payment = { checkout: 'STRIPE' } as never;
    const result = { ok: true as const, paymentId: 'p', totalMicros: 1 };

    expect(await silently(() => startOnlinePayment({ start: () => new Promise(() => undefined) }, payment, result, undefined, 5))).toBeNull();
  });
});

describe('an email address', () => {
  const field = { name: 'emails', type: 'EMAILS' as const, label: 'Email', required: true };

  it('is refused when Twenty would refuse it', () => {
    for (const wrong of ['a..b@x.org', '.a@x.org', 'a.@x.org', 'a@x', 'a@-x.org', 'é@x.org']) {
      expect(toFieldValue(field, wrong).status).toBe('INVALID');
    }

    for (const right of ["o'neil+news@sub.example.org", 'A@X.be', 'a.b-c_d@x-y.co.uk']) {
      expect(toFieldValue(field, right).status).toBe('VALID');
    }
  });
});
