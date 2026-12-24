import { describe, expect, it, vi } from 'vitest';

import { type RecordApi } from 'src/types/record-api';
import { type RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';
import { createPatientReader } from 'src/twenty-client/create-patient-reader';
import { fetchEmailTypes } from 'src/twenty-client/fetch-email-types';
import { applyEmailTypes } from 'src/utils/apply-email-types.util';
import { applyListRequirements } from 'src/utils/apply-list-requirements.util';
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

describe('two people in one form with the same email address', () => {
  const child = { ...PERSON_RECORD, key: 'child', mode: 'CREATE' as const };
  const definition = { ...ALWAYS_CREATE, records: [...ALWAYS_CREATE.records, child] };
  const createOnce = () => {
    let people = 0;

    return createApi({
      findIdByFilter: vi.fn(async () => 'people-1'),
      create: vi.fn(async (name: string) => {
        if (name !== 'people') return `${name}-id`;
        if (people > 0) throw DUPLICATE;
        people += 1;

        return 'people-1';
      }),
    });
  };

  it('are refused with a message, and count as a submission that wrote something', async () => {
    const api = createOnce();
    const values = { ...VALUES, child: { name: { firstName: 'Ben', lastName: 'Evil' }, emails: 'ada@example.com' } };

    expect(await silently(() => processSubmission(definition, values, api, MESSAGES))).toMatchObject({
      ok: false,
      status: 422,
      hasWritten: true,
      errors: [expect.stringContaining('someone else in this form')],
    });
    expect(api.remove).toHaveBeenCalledWith('people', 'people-1');
  });

  it('are refused too when the record looks for an existing person by email', async () => {
    for (const overwrite of [false, true]) {
      const known = { ...child, mode: 'UPSERT' as const, matchFieldName: 'emails', overwrite };
      const values = { ...VALUES, child: { name: { firstName: 'Ben', lastName: 'Evil' }, emails: 'ada@example.com' } };
      let people = 0;
      const api = createApi({
        findIdByFilter: vi.fn(async () => (people > 0 ? 'people-1' : null)),
        create: vi.fn(async (name: string) => {
          people += name === 'people' ? 1 : 0;

          return `${name}-1`;
        }),
      });

      expect(
        await silently(() => processSubmission({ ...definition, records: [...ALWAYS_CREATE.records, known] }, values, api, MESSAGES)),
      ).toMatchObject({ ok: false, status: 422, errors: [expect.stringContaining('someone else in this form')] });
      expect(api.update).not.toHaveBeenCalled();
    }
  });

  it('join a list once when the form holds it twice', async () => {
    const lists = [NEWSLETTER, { ...NEWSLETTER, key: 'again' }];
    const create = vi.fn(async (name: string) => `${name}-1`);
    const api = createApi({ create });

    await processSubmission({ ...ALWAYS_CREATE, lists }, VALUES, api, MESSAGES, { [NEWSLETTER.key]: true, again: true });
    expect(create.mock.calls.filter(([name]) => name === 'messageListMembers')).toHaveLength(1);
  });

  it('are one person when the answers are the same', async () => {
    expect(await processSubmission(definition, { ...VALUES, child: VALUES.person }, createOnce(), MESSAGES)).toEqual({ ok: true });
  });
});

describe('buildDuplicateFilters', () => {
  const field = (name: string, type: 'EMAILS' | 'LINKS') => ({ name, type, label: name, required: false });
  const record = { ...COMPANY_RECORD, fields: [field('domainName', 'LINKS'), field('emails', 'EMAILS')] };

  it('looks for a company by its domain, however it is typed', () => {
    for (const primaryLinkUrl of ['https://acme.org/', 'https://www.acme.org', 'https://acme.org/contact']) {
      const [first, second] = buildDuplicateFilters(record, { domainName: { primaryLinkUrl }, emails: { primaryEmail: 'info@acme.org' } });

      expect(first.type).toBe('LINKS');
      expect(first.filter).toContain('"acme.org"');
      expect(second).toEqual({ type: 'EMAILS', filter: 'emails.primaryEmail[eq]:"info@acme.org"' });
    }
  });

  it('does not take a page for its whole site, or a quote into the filter', () => {
    expect(buildDuplicateFilters({ ...record, objectNamePlural: 'partners' }, { domainName: { primaryLinkUrl: 'https://social.org/acme' } })[0].filter).not.toContain('"social.org"');
    expect(buildDuplicateFilters({ ...record, objectNamePlural: 'partners' }, { domainName: { primaryLinkUrl: 'https://a.org/"x' } })).toEqual([]);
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

describe('applyListRequirements', () => {
  const definition = { ...DEFINITION, lists: [NEWSLETTER] };

  it('leaves out a deleted list, and keeps it when the lists are not all known', () => {
    const other = { id: 'other', name: 'Other', requiredEmailTypeId: null };

    expect(applyListRequirements(definition, [other]).lists).toEqual([]);
    expect(applyListRequirements(definition, null).lists).toEqual([NEWSLETTER]);
    expect(applyListRequirements(definition, Array.from({ length: 200 }, () => other)).lists).toEqual([NEWSLETTER]);
  });
});

describe('fetchEmailTypes', () => {
  const failing = (message: string) => ({
    get: async () => Promise.reject(new RestApiClientError('refused', { status: 400, body: { messages: [message] } })),
  });

  it('is null without the Consents app, and fails on any other error', async () => {
    expect(await fetchEmailTypes(failing("object 'emailTypes' not found."))).toBeNull();
    await expect(fetchEmailTypes(failing('Connection terminated'))).rejects.toThrow('refused');
  });
});

describe('a long text in a web address field', () => {
  it('is checked at once', () => {
    const startedAt = performance.now();

    expect(toFieldValue({ name: 'site', type: 'LINKS', label: 'Site', required: true }, `${'a.'.repeat(2400)}a@`).status).toBe('INVALID');
    expect(performance.now() - startedAt).toBeLessThan(500);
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
