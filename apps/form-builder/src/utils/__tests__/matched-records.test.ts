import { describe, expect, it, vi } from 'vitest';

import { type RecordApi } from 'src/types/record-api';
import { countAccepted, countAttempt, type CountStore } from 'src/utils/count-submission.util';
import { getPublicFormMessages } from 'src/utils/get-public-form-messages.util';
import { isEmptyValue, keepEmptyFields } from 'src/utils/keep-empty-fields.util';
import { parseFormDefinition } from 'src/utils/parse-form-definition.util';
import { processSubmission } from 'src/utils/process-submission.util';

import { DEFINITION, NEWSLETTER_CONSENT } from './fixtures';

const { messages: MESSAGES } = getPublicFormMessages(undefined, undefined);
const VALUES = {
  person: { name: { firstName: 'Mallory', lastName: 'Evil' }, emails: 'ada@example.com' },
  company: { name: 'Evil Corp' },
};
const [PERSON_RECORD, COMPANY_RECORD] = DEFINITION.records;

const createApi = (existing: Record<string, unknown>, overrides: Partial<RecordApi> = {}): RecordApi => ({
  findIdByFilter: vi.fn(async (objectNamePlural: string) => (objectNamePlural === 'people' ? 'ada' : null)),
  read: vi.fn(async () => ({ id: 'ada', ...existing })),
  create: vi.fn(async (objectNamePlural: string) => `${objectNamePlural}-id`),
  update: vi.fn(async () => undefined),
  remove: vi.fn(async () => undefined),
  ...overrides,
});

describe('a submission that matches a known person', () => {
  it('leaves everything that is filled in alone, links included', async () => {
    const api = createApi({
      name: { firstName: 'Ada', lastName: 'Lovelace' },
      emails: { primaryEmail: 'ada@example.com', additionalEmails: null },
      companyId: 'analytical-engines',
    });

    expect(await processSubmission(DEFINITION, VALUES, api, MESSAGES)).toEqual({ ok: true });
    expect(api.update).not.toHaveBeenCalled();
  });

  it('fills only what is empty', async () => {
    const api = createApi({ name: { firstName: '', lastName: '' }, emails: { primaryEmail: 'ada@example.com' }, companyId: 'analytical-engines' });

    await processSubmission(DEFINITION, VALUES, api, MESSAGES);

    expect(api.update).toHaveBeenCalledWith('people', 'ada', { name: { firstName: 'Mallory', lastName: 'Evil' } });
  });

  it('overwrites only when the author of the form chose so', async () => {
    const api = createApi({ name: { firstName: 'Ada', lastName: 'Lovelace' }, companyId: 'x' });

    await processSubmission({ ...DEFINITION, records: [{ ...PERSON_RECORD, overwrite: true }, COMPANY_RECORD] }, VALUES, api, MESSAGES);

    expect(api.update).toHaveBeenCalledWith('people', 'ada', expect.objectContaining({ name: VALUES.person.name, companyId: 'companies-id' }));
  });

  it('gets its old values back when recording its consent fails', async () => {
    const api = createApi({ name: { firstName: '', lastName: '' }, emails: { primaryEmail: 'ada@example.com' }, companyId: null });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await processSubmission({ ...DEFINITION, consents: [NEWSLETTER_CONSENT] }, VALUES, api, MESSAGES, {}, {
      consents: { consent1: true },
      consentApi: { record: async () => Promise.reject(new Error('down')) },
    });

    log.mockRestore();
    expect(result.ok).toBe(false);
    expect(api.update).toHaveBeenLastCalledWith('people', 'ada', { name: { firstName: '', lastName: '' }, companyId: null });
  });

  it('undoes backwards, also an update whose answer got lost, with the client that may wait longer', async () => {
    const stored: Record<string, unknown> = { id: 'ada', name: { firstName: 'Ada', lastName: '' }, companyId: 'old' };
    const writing = (fails: () => boolean) =>
      createApi({}, {
        read: vi.fn(async () => ({ ...stored })),
        update: vi.fn(async (_name: string, _id: string, data: Record<string, unknown>) => {
          Object.assign(stored, data);
          if (fails()) throw new Error('socket hang up');
        }),
      });
    let updates = 0;
    const api = writing(() => ++updates === 2);
    const undoApi = writing(() => false);
    const records = [{ ...PERSON_RECORD, overwrite: true }, { ...PERSON_RECORD, key: 'person2', overwrite: true }, COMPANY_RECORD];
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // The same person twice, written differently: other answers would be refused.
    const values = { ...VALUES, person2: { ...VALUES.person, name: { firstName: 'MALLORY', lastName: 'EVIL' } } };
    const result = await processSubmission({ ...DEFINITION, records }, values, api, MESSAGES, {}, { undoApi });

    log.mockRestore();
    expect(result.ok).toBe(false);
    expect(undoApi.update).toHaveBeenCalledTimes(2);
    expect(undoApi.remove).toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
    expect(stored).toMatchObject({ name: { firstName: 'Ada', lastName: '' }, companyId: 'old' });
  });

  it('logs a created record that could not be removed after a failure', async () => {
    const api = createApi({}, {
      update: vi.fn(async () => Promise.reject(new Error('down'))),
      remove: vi.fn(async () => Promise.reject(new Error('forbidden'))),
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await processSubmission(DEFINITION, VALUES, api, MESSAGES);

    const logged = JSON.stringify(log.mock.calls);

    log.mockRestore();
    expect(logged).toContain('companies-id');
  });
});

describe('isEmptyValue', () => {
  it('looks past the parts Twenty fills in by itself', () => {
    expect(isEmptyValue({ amountMicros: null, currencyCode: 'EUR' })).toBe(true);
    expect(isEmptyValue({ primaryPhoneNumber: '', primaryPhoneCountryCode: 'BE', primaryPhoneCallingCode: '+32', additionalPhones: null })).toBe(true);
    expect(isEmptyValue({ markdown: '', blocknote: '[{}]' })).toBe(true);
    expect(isEmptyValue({ primaryEmail: '', additionalEmails: ['ada@example.com'] })).toBe(false);
  });

  it('sees zero and no as an answer', () => {
    expect(isEmptyValue(0)).toBe(false);
    expect(isEmptyValue(false)).toBe(false);
    expect(keepEmptyFields(PERSON_RECORD, { seats: 2, city: 'Gent' }, { seats: 0, city: null })).toEqual({ city: 'Gent' });
  });
});

describe('keepEmptyFields', () => {
  it('lets a known person tick a box, but not untick one', () => {
    const data = { volunteer: true, member: false, seats: 2 };

    expect(keepEmptyFields(PERSON_RECORD, data, { volunteer: false, member: true, seats: 0 })).toEqual({ volunteer: true });
  });
});

describe('parseFormDefinition', () => {
  it('keeps the choice to overwrite, only on a record that is matched', () => {
    const parse = (record: object) => parseFormDefinition({ ...DEFINITION, records: [record, COMPANY_RECORD] })?.records[0];

    expect(parse({ ...PERSON_RECORD, overwrite: true })).toMatchObject({ mode: 'UPSERT', overwrite: true });
    expect(parse({ ...PERSON_RECORD, overwrite: 'yes' })).not.toHaveProperty('overwrite');
    expect(parse({ ...PERSON_RECORD, mode: 'CREATE', overwrite: true })).not.toHaveProperty('overwrite');
  });

  it('keeps a form whose payment pointed at choices that are no longer allowed', () => {
    const parsed = parseFormDefinition({
      ...DEFINITION,
      pickers: [{ key: 'picker1', source: { objectNamePlural: 'people' }, line: {} }],
      payment: { currencyCode: 'EUR', paymentLinks: [{ pickerKey: 'picker1', joinColumnName: 'paymentId' }] },
    });

    expect(parsed).toMatchObject({ pickers: [], payment: { paymentLinks: [] } });
  });
});

describe('counting submissions', () => {
  const createStore = (): CountStore & { entries: Map<string, unknown> } => {
    const entries = new Map<string, unknown>();

    return { entries, get: async (key) => entries.get(key) ?? null, set: async (key, value) => void entries.set(key, value) };
  };

  it('starts over after ten minutes', async () => {
    const store = createStore();
    const send = (now: number) => countAttempt(store, 'form', '203.0.113.1', now);

    for (let index = 0; index < 20; index += 1) {
      expect(await send(index)).toBe(true);
    }

    expect(await send(599_999)).toBe(false);
    expect(await send(600_000)).toBe(true);
  });

  it('limits the form as a whole when every request has another address', async () => {
    const store = createStore();
    const results = [];

    for (let index = 0; index < 201; index += 1) {
      results.push(await countAttempt(store, 'form', `address-${index}`, 1));
      await countAccepted(store, 'form', 1);
    }

    expect(results.filter(Boolean)).toHaveLength(200);
    expect(results[200]).toBe(false);
    expect(await countAttempt(store, 'other', 'address-1', 1)).toBe(true);
    expect(JSON.stringify([...store.entries.values()])).not.toContain('address-');
  });

  it('lets visitors through when the store fails or holds something else', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failing: CountStore = { get: async () => Promise.reject(new Error('down')), set: async () => undefined };

    expect(await countAttempt(failing, 'form', '203.0.113.1')).toBe(true);
    log.mockRestore();
    expect(await countAttempt({ get: async () => 'x', set: async () => undefined }, 'form', undefined)).toBe(true);
  });
});
