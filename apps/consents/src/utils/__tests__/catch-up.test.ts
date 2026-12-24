import { describe, expect, it, vi } from 'vitest';

import { createMemoryRecordStore } from 'src/twenty-client/__tests__/memory-record-store';
import { createPatientStore } from 'src/twenty-client/create-patient-store';
import { fetchLatestDecidingChange } from 'src/twenty-client/fetch-latest-deciding-change';
import { type AppConfig } from 'src/types/app-config';
import { type StoredRecord } from 'src/types/record-store';
import { createMemo } from 'src/utils/__tests__/create-memo';
import { buildPreferencesUrl } from 'src/utils/build-preferences-url.util';
import { catchUpConsents } from 'src/utils/catch-up-consents.util';
import { reconcileConsent } from 'src/utils/reconcile-consent.util';
import { recordChanges } from 'src/utils/record-changes.util';
import { relinkPreferences } from 'src/utils/relink-preferences.util';
import { retrying } from 'src/utils/retrying.util';

const NOW = Date.parse('2027-01-10T10:00:00.000Z');
const config: AppConfig = {
  signingSecret: 'secret',
  brevoApiKey: null,
  senderEmail: '',
  senderName: '',
  organizationName: 'Vzw',
  publicBaseUrl: 'https://crm.test',
};
const options = { stopAt: NOW + 1000, clock: () => NOW };
const consent = (id: string, status: string | null, updatedAt = '2027-01-05T00:00:00.000Z'): StoredRecord => ({
  id,
  personId: `person-${id}`,
  emailTypeId: 'news',
  status,
  updatedAt,
});
const change = (consentId: string, action: string, at: string, createdAt = at): StoredRecord => ({
  id: `${consentId}-${action}-${at}`,
  consentId,
  action,
  occurredAt: at,
  createdAt,
  updatedAt: createdAt,
});
const GRANTED_AT = '2027-01-01T00:00:00.000Z';
const LATER = '2027-01-06T00:00:00.000Z';

describe('catchUpConsents', () => {
  it('logs withdrawals from a bulk edit whose function never ran, over several pages', async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `c${index}`);
    const { store, tables } = createMemoryRecordStore({
      consents: ids.map((id) => consent(id, 'WITHDRAWN')),
      consentChanges: ids.map((id) => change(id, 'GRANTED', GRANTED_AT)),
    });
    const memo = createMemo();

    expect(await catchUpConsents(store, memo, config, NOW, options)).toBe(150);
    expect(tables.consentChanges.filter(({ action, source }) => action === 'WITHDRAWN' && source === 'MANUAL')).toHaveLength(150);
    expect(await catchUpConsents(store, memo, config, NOW + 3_600_000, { ...options, stopAt: NOW + 1 })).toBe(0);
  });

  it('lets a withdrawal in the history win from a granted status', async () => {
    const { store, tables } = createMemoryRecordStore({
      consents: [consent('c', 'GRANTED', LATER)],
      consentChanges: [change('c', 'GRANTED', GRANTED_AT), change('c', 'WITHDRAWN', '2027-01-02T00:00:00.000Z')],
    });

    expect(await catchUpConsents(store, createMemo(), config, NOW, options)).toBe(1);
    expect(tables.consents[0].status).toBe('WITHDRAWN');
    expect(tables.consentChanges).toHaveLength(2);
  });

  it('follows a change someone corrected to withdrawn after it was handled', async () => {
    const { store, tables } = createMemoryRecordStore({
      consents: [consent('c', 'GRANTED', GRANTED_AT)],
      consentChanges: [change('c', 'GRANTED', GRANTED_AT)],
    });
    const memo = createMemo();

    expect(await catchUpConsents(store, memo, config, NOW, options)).toBe(0);
    Object.assign(tables.consentChanges[0], { action: 'WITHDRAWN', updatedAt: LATER });

    expect(await catchUpConsents(store, memo, config, NOW, options)).toBe(1);
    expect(tables.consents[0].status).toBe('WITHDRAWN');
  });

  it('does not take a request after a withdrawal for a grant', async () => {
    const { store, tables } = createMemoryRecordStore({
      consents: [consent('c', 'GRANTED')],
      consentChanges: [
        change('c', 'GRANTED', GRANTED_AT),
        change('c', 'WITHDRAWN', '2027-01-02T00:00:00.000Z'),
        change('c', 'REQUESTED', '2027-01-02T00:01:00.000Z'),
      ],
    });

    await catchUpConsents(store, createMemo(), config, NOW, options);
    expect(tables.consents[0].status).toBe('PENDING');
    expect(tables.consentChanges).toHaveLength(3);
  });

  it('follows a grant added after the withdrawal', async () => {
    const { store, tables } = createMemoryRecordStore({
      consents: [consent('c', 'WITHDRAWN')],
      consentChanges: [change('c', 'WITHDRAWN', GRANTED_AT), change('c', 'GRANTED', LATER)],
    });

    await catchUpConsents(store, createMemo(), config, NOW, options);
    expect(tables.consents[0].status).toBe('GRANTED');
  });

  it('goes on when one consent cannot be corrected', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { store, tables } = createMemoryRecordStore({
      consents: [consent('a', 'WITHDRAWN'), consent('b', 'WITHDRAWN')],
      consentChanges: [change('a', 'GRANTED', GRANTED_AT), change('b', 'GRANTED', GRANTED_AT)],
    });
    const update = async (name: string, id: string, data: Record<string, unknown>) =>
      id === 'a' ? Promise.reject(Object.assign(new Error('invalid'), { status: 400 })) : store.update(name, id, data);

    expect(await catchUpConsents({ ...store, update }, createMemo(), config, NOW, options)).toBe(1);
    expect(tables.consentChanges.filter(({ action }) => action === 'WITHDRAWN')).toMatchObject([{ consentId: 'b' }]);
  });

  it('leaves records of the last minutes to the functions that react to them', async () => {
    const { store } = createMemoryRecordStore({ consents: [consent('c', 'WITHDRAWN', new Date(NOW - 1000).toISOString())] });

    expect(await catchUpConsents(store, createMemo(), config, NOW, options)).toBe(0);
  });
});

describe('recordChanges on a withdrawal the history does not have yet', () => {
  it('makes a request pending instead of bringing the older grant back', async () => {
    const { store, tables } = createMemoryRecordStore({
      people: [{ id: 'person-c' }],
      consents: [consent('c', 'WITHDRAWN')],
      consentChanges: [change('c', 'GRANTED', GRANTED_AT)],
    });

    const result = await recordChanges(
      store,
      config,
      { personId: 'person-c', changes: [{ emailTypeId: 'news', action: 'REQUESTED', source: 'FORM' }] },
      {},
      NOW,
    );

    expect(result.consents).toEqual([{ emailTypeId: 'news', status: 'PENDING' }]);
    expect(tables.consentChanges.map(({ action }) => action)).toEqual(['GRANTED', 'WITHDRAWN', 'REQUESTED']);
  });
});

describe('a change dated in the future', () => {
  it('counts from the moment it was created, so a later withdrawal stands', async () => {
    const { store, tables } = createMemoryRecordStore({
      consents: [consent('c', 'GRANTED')],
      consentChanges: [change('c', 'GRANTED', '2030-01-01T00:00:00.000Z', GRANTED_AT), change('c', 'WITHDRAWN', LATER)],
    });

    await reconcileConsent(store, config, 'c', NOW);
    expect(tables.consents[0].status).toBe('WITHDRAWN');
    expect((await fetchLatestDecidingChange(store, 'c'))?.action).toBe('WITHDRAWN');
  });
});

describe('relinkPreferences', () => {
  it('renews the links once after the secret changed, a part per run', async () => {
    const people = Array.from({ length: 250 }, (_, index) => ({
      id: `p${String(index).padStart(3, '0')}`,
      createdAt: GRANTED_AT,
      preferencesUrl: 'https://crm.test/old',
    }));
    const { store, tables } = createMemoryRecordStore({ people: [...people, { id: 'zz-none', createdAt: GRANTED_AT }] });
    const memo = createMemo();

    expect(await relinkPreferences(store, memo, config, NOW, { ...options, max: 100 })).toBe(200);
    expect(await relinkPreferences(store, memo, config, NOW, { ...options, max: 100 })).toBe(50);
    expect(await relinkPreferences(store, memo, config, NOW, { ...options, max: 100 })).toBe(0);
    expect(tables.people[249].preferencesUrl).toBe(buildPreferencesUrl('https://crm.test', 'p249', 'secret'));
    expect(tables.people[250].preferencesUrl).toBeUndefined();
    expect(await relinkPreferences(store, memo, { ...config, signingSecret: 'new' }, NOW, { ...options, max: 300 })).toBe(250);
  });
});

describe('waiting and trying again', () => {
  const refused = Object.assign(new Error('Too many requests'), { status: 429 });

  it('waits when Twenty refuses a request, and stops when the time is up', async () => {
    const { store } = createMemoryRecordStore({ people: [{ id: 'ann' }] });
    const findOne = vi.fn(store.findOne).mockRejectedValueOnce(refused);
    let time = 0;
    const sleep = async (ms: number) => {
      time += ms;
    };
    const patient = createPatientStore({ ...store, findOne }, { stopWaitingAt: 30_000, clock: () => time, sleep });

    expect(await patient.findOne('people', 'ann')).toMatchObject({ id: 'ann' });
    expect(time).toBe(10_000);
    findOne.mockRejectedValue(refused);
    await expect(patient.findOne('people', 'ann')).rejects.toBe(refused);
  });

  it('asks Twenty to run a function again only for a failure that can pass', async () => {
    const failing = (error: Error) => retrying(async () => Promise.reject(error));

    await expect(failing(refused)).rejects.toMatchObject({ name: 'RetryableLogicFunctionError' });
    await expect(failing(new TypeError('fetch failed'))).rejects.toMatchObject({ name: 'RetryableLogicFunctionError' });
    await expect(failing(new Error('wrong field'))).rejects.toMatchObject({ name: 'Error' });
  });
});
