import { describe, expect, it } from 'vitest';

import { createMemoryRecordStore } from 'src/twenty-client/__tests__/memory-record-store';
import { setListMembership } from 'src/twenty-client/set-list-membership';
import { type RecordStore, type StoredRecord } from 'src/types/record-store';
import { createMemo } from 'src/utils/__tests__/create-memo';
import { joinWaitingLists, settleAllLists, settleListsOfPerson, settleNewMember } from 'src/utils/list-consent.util';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2027-01-10T10:00:00.000Z');
const OLD = '2027-01-01T00:00:00.000Z';
const consent = (personId: string, status: string | null, extra: Record<string, unknown> = {}): StoredRecord => ({
  id: `consent-${personId}`,
  personId,
  emailTypeId: 'news',
  status,
  createdAt: OLD,
  ...extra,
});
const member = (listId: string, personId: string, createdAt = OLD): StoredRecord => ({ id: `${listId}-${personId}`, listId, personId, createdAt });
const seed = (consents: StoredRecord[], messageListMembers: StoredRecord[]) =>
  createMemoryRecordStore({
    messageLists: [
      { id: 'climate', requiredEmailTypeId: 'news' },
      { id: 'walks', requiredEmailTypeId: 'news' },
      { id: 'volunteers', requiredEmailTypeId: null },
    ],
    consents,
    messageListMembers,
  });
const listsOf = (members: StoredRecord[], personId: string) =>
  members.filter((row) => row.personId === personId).map(({ listId }) => listId).sort();
const settled = { stopAt: NOW + 1000, clock: () => NOW };

describe('lists that require consent', () => {
  it('lose someone who withdraws, who does not come back by consenting again', async () => {
    const { store, tables } = seed(
      [consent('ann', 'WITHDRAWN', { withdrawnAt: OLD })],
      [member('climate', 'ann'), member('walks', 'ann'), member('volunteers', 'ann')],
    );
    const memo = createMemo();

    expect(await settleListsOfPerson(store, memo, 'ann', 'news', NOW)).toEqual({ joined: 0, left: 2 });
    expect(listsOf(tables.messageListMembers, 'ann')).toEqual(['volunteers']);

    tables.consents[0].status = 'GRANTED';
    expect(await settleListsOfPerson(store, memo, 'ann', 'news', NOW)).toEqual({ joined: 0, left: 0 });
    expect(listsOf(tables.messageListMembers, 'ann')).toEqual(['volunteers']);
  });

  it('get someone from a form once they confirm', async () => {
    const { store, tables } = seed([consent('ann', 'PENDING')], [member('climate', 'ann')]);
    const memo = createMemo();

    expect(await settleNewMember(store, memo, { listId: 'climate', personId: 'ann' }, NOW)).toBe('waits');
    expect(listsOf(tables.messageListMembers, 'ann')).toEqual([]);

    tables.consents[0].status = 'GRANTED';
    expect(await settleListsOfPerson(store, memo, 'ann', 'news', NOW + DAY)).toEqual({ joined: 1, left: 0 });
    expect(listsOf(tables.messageListMembers, 'ann')).toEqual(['climate']);
    expect(await settleListsOfPerson(store, memo, 'ann', 'news', NOW + DAY)).toEqual({ joined: 0, left: 0 });
  });

  it('do not get a choice from before a withdrawal or from too long ago', async () => {
    for (const [patch, at] of [
      [{ withdrawnAt: new Date(NOW + 1000).toISOString() }, NOW + DAY],
      [{}, NOW + 31 * DAY],
    ] as const) {
      const { store, tables } = seed([consent('ann', null)], [member('climate', 'ann')]);
      const memo = createMemo();

      await settleNewMember(store, memo, { listId: 'climate', personId: 'ann' }, NOW);
      Object.assign(tables.consents[0], { status: 'GRANTED', ...patch });

      expect((await settleListsOfPerson(store, memo, 'ann', 'news', at)).joined).toBe(0);
    }
  });

  it('keep someone whose consent comes in while they are taken off', async () => {
    const { store, tables } = seed([consent('ann', null)], [member('climate', 'ann')]);
    const memo = createMemo();
    const racing: RecordStore = {
      ...store,
      remove: async (name, id) => {
        // The form records the consent and its function runs before the removal.
        tables.consents[0].status = 'GRANTED';
        await settleListsOfPerson(store, memo, 'ann', 'news', NOW);
        await memo.set('waiting:climate:ann', NOW);
        await store.remove(name, id);
      },
    };

    expect(await settleNewMember(racing, memo, { listId: 'climate', personId: 'ann' }, NOW)).toBe('stays');
    expect(listsOf(tables.messageListMembers, 'ann')).toEqual(['climate']);
  });

  it('keep members with consent, and lists without a requirement keep everyone', async () => {
    const { store, tables } = seed([consent('ann', 'GRANTED')], [member('climate', 'ann'), member('volunteers', 'bob')]);

    expect(await settleNewMember(store, createMemo(), { listId: 'climate', personId: 'ann' }, NOW)).toBe('stays');
    expect(await settleNewMember(store, createMemo(), { listId: 'volunteers', personId: 'bob' }, NOW)).toBe('stays');
    expect(tables.messageListMembers).toHaveLength(2);
  });

  it('are gone over every hour, where someone who just joined is left alone', async () => {
    const { store, tables } = seed(
      [consent('ann', 'GRANTED'), consent('bob', 'PENDING'), { ...consent('ann', 'GRANTED'), id: 'second' }, consent('dan', 'WITHDRAWN')],
      [
        member('climate', 'ann'),
        member('climate', 'bob'),
        member('climate', 'cas'),
        member('walks', 'dan'),
        member('volunteers', 'dan'),
        member('climate', 'eva', new Date(NOW - 1000).toISOString()),
      ],
    );
    const memo = createMemo();

    expect(await settleAllLists(store, memo, NOW, settled)).toBe(3);
    expect(tables.messageListMembers.map(({ id }) => id).sort()).toEqual(['climate-ann', 'climate-eva', 'volunteers-dan']);

    // Bob had asked for it and joins when he confirms.
    tables.consents[1].status = 'GRANTED';
    expect((await settleListsOfPerson(store, memo, 'bob', 'news', NOW)).joined).toBe(1);
  });

  it('keep someone whose history says granted while the consent is still behind', async () => {
    const { store, tables } = seed([consent('ann', null), consent('bob', 'WITHDRAWN')], [member('climate', 'ann'), member('climate', 'bob')]);

    tables.consentChanges = ['ann', 'bob'].map((id) => ({ id: `change-${id}`, consentId: `consent-${id}`, action: 'GRANTED', createdAt: OLD }));

    expect(await settleAllLists(store, createMemo(), NOW, settled)).toBe(1);
    expect(listsOf(tables.messageListMembers, 'ann')).toEqual(['climate']);
  });

  it('get someone the hourly run took off, who joined shortly before, once they consent', async () => {
    const { store, tables } = seed([], [member('climate', 'ann'), member('climate', 'bob', '2026-11-01T00:00:00.000Z')]);
    const memo = createMemo();

    expect(await settleAllLists(store, memo, NOW, settled)).toBe(2);
    tables.consents.push(consent('ann', 'GRANTED'), consent('bob', 'GRANTED'));

    // The functions that react to the consents never ran.
    await joinWaitingLists(store, memo, tables.consents, NOW + DAY);
    expect(listsOf(tables.messageListMembers, 'ann')).toEqual(['climate']);
    expect(listsOf(tables.messageListMembers, 'bob')).toEqual([]);
  });

  it('accept that another run changed the same membership first', async () => {
    const { store } = seed([], [member('climate', 'ann')]);
    const refuse = (status: number, message: string) => async () => Promise.reject(Object.assign(new Error('refused'), { status, body: { messages: [message] } }));
    const taken = { ...store, create: refuse(400, 'A duplicate entry was detected'), remove: refuse(404, 'Record not found') };

    await setListMembership(taken, 'climate', 'bob', true);
    await setListMembership(taken, 'climate', 'ann', false);
    await expect(setListMembership({ ...store, create: refuse(400, 'Invalid') }, 'climate', 'bob', true)).rejects.toThrow('refused');
  });
});
