import { describe, expect, it } from 'vitest';

import { createMemoryRecordStore } from 'src/twenty-client/__tests__/memory-record-store';
import { fetchPreferenceData } from 'src/twenty-client/fetch-preference-data';
import { type AppConfig } from 'src/types/app-config';
import { type StoredRecord } from 'src/types/record-store';
import { buildPreferencesUrl } from 'src/utils/build-preferences-url.util';
import { combineStatuses } from 'src/utils/combine-statuses.util';
import { confirmSubmission } from 'src/utils/confirm-submission.util';
import { reconcileConsent } from 'src/utils/reconcile-consent.util';
import { recordChanges } from 'src/utils/record-changes.util';

const NOW = 1_800_000_100_000;
const config: AppConfig = {
  signingSecret: 'secret',
  brevoApiKey: null,
  senderEmail: '',
  senderName: '',
  organizationName: 'Vzw',
  publicBaseUrl: 'https://crm.test',
};
const OLD = '2026-01-01T00:00:00.000Z';
const consent = (id: string, status: string): StoredRecord => ({
  id,
  personId: 'ann',
  emailTypeId: 'news',
  status,
  createdAt: OLD,
  ...(status === 'WITHDRAWN' ? { withdrawnAt: OLD } : {}),
});
const change = (consentId: string, action: string): StoredRecord => ({ id: `${consentId}-x`, consentId, action, occurredAt: OLD, createdAt: OLD });

// Ann has two consents for the newsletter, as after merging two people.
const seed = (first: string, second: string) =>
  createMemoryRecordStore({
    people: [{ id: 'ann', name: { firstName: 'Ann' } }],
    emailTypes: [{ id: 'news', name: 'Nieuwsbrief', isActive: true }],
    consents: [consent('one', first), consent('two', second)],
    consentChanges: [change('one', first === 'PENDING' ? 'REQUESTED' : first), change('two', second === 'PENDING' ? 'REQUESTED' : second)],
  });
const statusOf = async (store: ReturnType<typeof seed>['store']) => (await fetchPreferenceData(store, 'ann'))?.emailTypes[0].status;
const record = (store: ReturnType<typeof seed>['store'], action: 'GRANTED' | 'WITHDRAWN' | 'REQUESTED', now = NOW) =>
  recordChanges(store, config, { personId: 'ann', changes: [{ emailTypeId: 'news', action, source: 'FORM' }] }, {}, now);
const tokenOf = (url: unknown) => String(url).split('token=')[1];

describe('someone with several consents for one email type', () => {
  it('counts as withdrawn as soon as one of them is', () => {
    expect(combineStatuses(['GRANTED', 'WITHDRAWN'])).toBe('WITHDRAWN');
    expect(combineStatuses(['PENDING', 'GRANTED', null])).toBe('GRANTED');
    expect(combineStatuses([null])).toBeNull();
    expect(combineStatuses([])).toBeNull();
  });

  it('withdraws and grants all of them', async () => {
    const { store, tables } = seed('GRANTED', 'GRANTED');

    await record(store, 'WITHDRAWN');
    expect(tables.consents.map(({ status }) => status)).toEqual(['WITHDRAWN', 'WITHDRAWN']);

    await record(store, 'GRANTED', NOW + 1000);
    expect(tables.consents.map(({ status }) => status)).toEqual(['GRANTED', 'GRANTED']);
  });

  it.each([
    ['WITHDRAWN', 'GRANTED'],
    ['GRANTED', 'WITHDRAWN'],
  ])('does not let a form bring back a grant (%s, %s) and lets the confirmation do so', async (first, second) => {
    const { store, tables } = seed(first, second);

    expect((await record(store, 'REQUESTED')).consents[0].status).toBe('PENDING');
    expect(await statusOf(store)).toBe('WITHDRAWN');
    expect(tables.consents.map(({ status }) => status).sort()).toEqual(['PENDING', 'WITHDRAWN']);

    // Sent again, it keeps its link.
    expect((await record(store, 'REQUESTED', NOW + 1000)).confirmation).toMatchObject({ reason: 'recently-sent' });

    const pending = tables.consents.find(({ status }) => status === 'PENDING');

    expect(await confirmSubmission(store, config, tokenOf(pending?.confirmationUrl), {}, NOW + 2000)).toMatchObject({ ok: true });
    expect(tables.consents.map(({ status }) => status)).toEqual(['GRANTED', 'GRANTED']);
  });

  it('refuses the link after a later withdrawal on the other consent', async () => {
    const { store, tables } = seed('WITHDRAWN', 'WITHDRAWN');

    await record(store, 'REQUESTED');
    const pending = tables.consents.find(({ status }) => status === 'PENDING');
    const other = tables.consents.find(({ status }) => status === 'WITHDRAWN');

    await store.create('consentChanges', { consentId: other?.id, action: 'WITHDRAWN', occurredAt: new Date(NOW + 500).toISOString(), createdAt: new Date(NOW + 500).toISOString() });

    expect(await confirmSubmission(store, config, tokenOf(pending?.confirmationUrl), {}, NOW + 2000)).toEqual({ ok: false });
  });

  it('keeps a grant when a form is sent again, also with an older request beside it', async () => {
    const { store } = seed('PENDING', 'GRANTED');

    expect(await record(store, 'REQUESTED')).toMatchObject({ consents: [{ status: 'GRANTED' }], confirmation: null });
    expect(await statusOf(store)).toBe('GRANTED');
  });
});

describe('consents that follow their history', () => {
  it('gets the date of the change, not of the moment it was read', async () => {
    const { store, tables } = createMemoryRecordStore({
      consents: [{ ...consent('one', ''), status: null }],
      consentChanges: [change('one', 'GRANTED')],
    });

    await reconcileConsent(store, config, 'one', NOW);

    expect(tables.consents[0]).toMatchObject({ status: 'GRANTED', grantedAt: OLD });
  });

  it('ignores a change without an action', async () => {
    const { store, tables } = createMemoryRecordStore({
      consents: [consent('one', 'GRANTED')],
      consentChanges: [change('one', 'GRANTED'), { id: 'empty', consentId: 'one', createdAt: '2026-02-01T00:00:00.000Z' }],
    });

    expect(await reconcileConsent(store, config, 'one', NOW)).toBe(false);
    expect(tables.consents[0].status).toBe('GRANTED');
  });

  it('shows a type that is no longer active to who gave consent for it', async () => {
    const { store } = createMemoryRecordStore({
      people: [{ id: 'ann' }, { id: 'bob' }],
      emailTypes: [{ id: 'news', name: 'Nieuwsbrief', isActive: false }],
      consents: [consent('one', 'GRANTED')],
    });

    expect((await fetchPreferenceData(store, 'ann'))?.emailTypes).toMatchObject([{ id: 'news', status: 'GRANTED' }]);
    expect((await fetchPreferenceData(store, 'bob'))?.emailTypes).toEqual([]);
    expect(buildPreferencesUrl('https://crm.test', 'ann', 's')).not.toBe(buildPreferencesUrl('https://crm.test', 'bob', 's'));
  });
});
