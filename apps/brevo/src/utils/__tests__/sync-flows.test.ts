import { afterEach, describe, expect, it, vi } from 'vitest';

import { BrevoError } from 'src/utils/brevo-error.util';
import { ensureBrevoList } from 'src/utils/ensure-brevo-list.util';
import { releaseAddress } from 'src/utils/release-address.util';
import { stopSyncWithoutEmailType } from 'src/utils/stop-sync-without-email-type.util';
import { syncAll } from 'src/utils/sync-all.util';
import { syncMembership } from 'src/utils/sync-membership.util';
import { syncPerson } from 'src/utils/sync-person.util';
import { consent, fakeServices, list } from 'src/utils/__tests__/fake-services';

const ANN = 'ann@example.org';
const BOB = 'bob@example.org';
const onClimate = (...ids: string[]) => ids.map((personId) => ({ listId: 'climate', personId }));

afterEach(() => vi.restoreAllMocks());

describe('syncPerson', () => {
  it('writes names, the preferences link and one attribute per consent', async () => {
    const { state, twenty, brevo } = fakeServices({
      people: { ann: { email: ' Ann@Example.org ', firstName: 'Ann', lastName: 'Peeters', preferencesUrl: 'https://crm.test/p' } },
      consents: { ann: [consent('news', true), consent('actions', false)] },
      members: onClimate('ann'),
    });

    expect(await syncPerson(twenty, brevo, 'ann')).toEqual({ synced: true });
    expect(state.contacts).toEqual({
      [ANN]: {
        attributes: {
          FIRSTNAME: 'Ann',
          LASTNAME: 'Peeters',
          PREFERENCES_URL: 'https://crm.test/p',
          CONSENT_NIEUWSBRIEF: true,
          CONSENT_ACTIES: false,
        },
        listIds: [12],
      },
    });
    expect(state.attributes).toEqual({ CONSENT_NIEUWSBRIEF: 'boolean', CONSENT_ACTIES: 'boolean', PREFERENCES_URL: 'text', FIRSTNAME: 'text', LASTNAME: 'text' });
  });

  it('skips people without an email, and people with nothing to write', async () => {
    const { state, twenty, brevo } = fakeServices({ people: { ann: { email: ANN }, bob: { email: null } } });

    expect(await syncPerson(twenty, brevo, 'bob')).toEqual({ synced: false });
    expect(await syncPerson(twenty, brevo, 'ann')).toEqual({ synced: false });
    expect(state.contacts).toEqual({});
  });

  it('keeps a member off a list whose required consent is not granted', async () => {
    const lists = [list({ requiredEmailTypeId: 'news' }), list({ id: 'open', name: 'Open', brevoListId: 13 })];
    const members = [...onClimate('ann'), { listId: 'open', personId: 'ann' }];

    for (const consents of [[], [consent('news', false)], [consent('actions', true)]]) {
      const { state, twenty, brevo } = fakeServices({ lists, members, consents: { ann: consents } });

      await syncPerson(twenty, brevo, 'ann');
      expect(state.contacts[ANN].listIds).toEqual([13]);
    }

    const { state, twenty, brevo } = fakeServices({ lists, members, consents: { ann: [consent('news', true)] } });

    await syncPerson(twenty, brevo, 'ann');
    expect(state.contacts[ANN].listIds).toEqual([12, 13]);
  });

  it('takes someone who withdraws off the list, and leaves the lists Brevo has of its own', async () => {
    const { state, twenty, brevo } = fakeServices({
      lists: [list({ requiredEmailTypeId: 'news' })],
      members: onClimate('ann'),
      consents: { ann: [consent('news', false)] },
      contacts: { [ANN]: { listIds: [12, 500], attributes: { CONSENT_NIEUWSBRIEF: true } } },
    });

    await syncPerson(twenty, brevo, 'ann');
    expect(state.contacts[ANN]).toMatchObject({ listIds: [500], attributes: { CONSENT_NIEUWSBRIEF: false } });
  });

  it('still takes someone off the list when Brevo refuses the contact', async () => {
    const { state, twenty, brevo } = fakeServices({ contacts: { [ANN]: { listIds: [12], attributes: {} } } });

    brevo.upsertContact.mockRejectedValue(new BrevoError('invalid', 400));

    await expect(syncPerson(twenty, brevo, 'ann')).rejects.toThrow('invalid');
    expect(state.contacts[ANN].listIds).toEqual([]);
  });

  it('clears a consent that no longer exists in Twenty', async () => {
    const { state, twenty, brevo } = fakeServices({ contacts: { [ANN]: { listIds: [], attributes: { CONSENT_ACTIES: true } } } });

    await syncPerson(twenty, brevo, 'ann');
    expect(state.contacts[ANN].attributes.CONSENT_ACTIES).toBe(false);
  });

  it('writes again when a consent was withdrawn while it was writing', async () => {
    const { state, twenty, brevo } = fakeServices({
      lists: [list({ requiredEmailTypeId: 'news' })],
      members: onClimate('ann'),
      consents: { ann: [consent('news', true)] },
    });
    const write = brevo.upsertContact.getMockImplementation() as (body: object) => Promise<void>;

    brevo.upsertContact.mockImplementationOnce(async (body: object) => {
      await write(body);
      state.consents.ann = [consent('news', false)];
    });

    await syncPerson(twenty, brevo, 'ann');
    expect(state.contacts[ANN]).toMatchObject({ listIds: [], attributes: { CONSENT_NIEUWSBRIEF: false } });
  });
});

describe('syncMembership', () => {
  it('creates the Brevo list once and adds the member to it', async () => {
    const { state, twenty, brevo } = fakeServices({ lists: [list({ brevoListId: null })], members: onClimate('ann') });

    await syncMembership(twenty, brevo, 'climate', 'ann');
    await syncMembership(twenty, brevo, 'climate', 'ann');

    expect(brevo.createList.mock.calls).toEqual([['Klimaat']]);
    expect(brevo.findEmptyList).not.toHaveBeenCalled();
    expect(state.lists[0].brevoListId).toBe(99);
    expect(state.contacts[ANN].listIds).toEqual([99]);
  });

  it('takes a former member off the list', async () => {
    const { state, twenty, brevo } = fakeServices({ contacts: { [ANN]: { listIds: [12], attributes: {} } } });

    await syncMembership(twenty, brevo, 'climate', 'ann');
    expect(state.contacts[ANN].listIds).toEqual([]);
  });

  it('ignores lists that are not synced', async () => {
    const { twenty, brevo } = fakeServices({ lists: [list({ isSynced: false, brevoListId: null })], members: onClimate('ann') });

    expect(await syncMembership(twenty, brevo, 'climate', 'ann')).toEqual({ synced: false });
    expect(brevo.upsertContact).not.toHaveBeenCalled();
  });
});

describe('ensureBrevoList', () => {
  it('uses the Brevo list another run created at the same time, and deletes its own', async () => {
    const { twenty, brevo } = fakeServices();

    twenty.getList.mockResolvedValue(list({ brevoListId: 77 }));

    expect(await ensureBrevoList(twenty, brevo, list({ brevoListId: null }))).toBe(77);
    expect(brevo.deleteList).toHaveBeenCalledWith(99);
  });

  it('takes no left behind Brevo list when two lists have the same name', async () => {
    const twin = list({ id: 'twin', brevoListId: 5 });
    const { twenty, brevo } = fakeServices({ lists: [list({ brevoListId: null }), twin] });

    await ensureBrevoList(twenty, brevo, list({ brevoListId: null }), { reusesEmptyList: true });
    expect(brevo.findEmptyList).not.toHaveBeenCalled();
    expect(brevo.createList).toHaveBeenCalledWith('Klimaat');
  });

  it('never deletes a left behind Brevo list when another run was first', async () => {
    const { twenty, brevo } = fakeServices();

    brevo.findEmptyList.mockResolvedValue(9);
    twenty.getList.mockResolvedValue(list({ brevoListId: 77 }));

    expect(await ensureBrevoList(twenty, brevo, list({ brevoListId: null }), { reusesEmptyList: true })).toBe(77);
    expect(brevo.createList).not.toHaveBeenCalled();
    expect(brevo.deleteList).not.toHaveBeenCalled();
  });
});

describe('round 3', () => {
  it('writes a withdrawal when Brevo refuses a list, and still joins the other lists', async () => {
    const { state, twenty, brevo } = fakeServices({
      lists: [list({ id: 'gone', brevoListId: 11 }), list()],
      members: [{ listId: 'gone', personId: 'ann' }, ...onClimate('ann')],
      consents: { ann: [consent('news', false)] },
      contacts: { [ANN]: { listIds: [], attributes: { CONSENT_NIEUWSBRIEF: true } } },
    });
    const write = brevo.upsertContact.getMockImplementation() as (body: object) => Promise<void>;

    brevo.upsertContact.mockImplementation(async (body: object) => {
      if ((body as { listIds?: number[] }).listIds?.includes(11)) {
        throw new BrevoError('List does not exist', 400);
      }

      await write(body);
    });

    await expect(syncPerson(twenty, brevo, 'ann')).rejects.toThrow('List does not exist');
    expect(state.contacts[ANN]).toMatchObject({ listIds: [12], attributes: { CONSENT_NIEUWSBRIEF: false } });
  });

  it('empties the Brevo list when the required email type was deleted, also after its trash is emptied', async () => {
    const { state, twenty, brevo } = fakeServices({
      lists: [list({ requiredEmailTypeId: 'news' })],
      emailTypeIds: ['actions'],
      members: onClimate('ann'),
      contacts: { [ANN]: { listIds: [12], attributes: {} } },
    });

    await syncAll(twenty, brevo);
    expect(state.contacts[ANN].listIds).toEqual([]);

    state.lists = state.lists.map((entry) => ({ ...entry, requiredEmailTypeId: null }));
    await syncAll(twenty, brevo);
    expect(state.contacts[ANN].listIds).toEqual([]);
  });

  it('keeps syncing lists whose email type exists or that need none', async () => {
    const { state, twenty } = fakeServices({ lists: [list({ requiredEmailTypeId: 'news' }), list({ id: 'open' })] });

    expect(await stopSyncWithoutEmailType(twenty)).toEqual({ stopped: 0 });
    expect(state.lists.every(({ isSynced }) => isSynced)).toBe(true);
  });
});

describe('releaseAddress', () => {
  it('takes an address nobody has any more off the lists and clears its consents', async () => {
    const { state, twenty, brevo } = fakeServices({
      people: {},
      contacts: { [ANN]: { listIds: [12, 500], attributes: { CONSENT_NIEUWSBRIEF: true, FIRSTNAME: 'Ann' } } },
    });

    expect(await releaseAddress(twenty, brevo, ' Ann@example.org')).toEqual({ released: true });
    expect(state.contacts[ANN]).toEqual({ listIds: [500], attributes: { CONSENT_NIEUWSBRIEF: false, FIRSTNAME: 'Ann' } });
  });

  it('keeps an address someone else has', async () => {
    const { state, twenty, brevo } = fakeServices({
      members: onClimate('ann'),
      contacts: { [ANN]: { listIds: [12], attributes: {} } },
    });

    expect(await releaseAddress(twenty, brevo, ANN)).toEqual({ released: false });
    expect(state.contacts[ANN].listIds).toEqual([12]);
  });

  it('does not add an unknown address to Brevo', async () => {
    const { state, twenty, brevo } = fakeServices({ people: {} });

    expect(await releaseAddress(twenty, brevo, ANN)).toEqual({ released: false });
    expect(await releaseAddress(twenty, brevo, '')).toEqual({ released: false });
    expect(state.contacts).toEqual({});
  });
});

describe('syncAll', () => {
  const two = { ann: { email: ANN }, bob: { email: BOB } };
  const done = { lists: 1, updated: 0, failed: 0, failedLists: 0, postponed: 0 };

  it('adds missing members and people who only have a consent, then has nothing left to do', async () => {
    const { state, twenty, brevo } = fakeServices({ people: two, members: onClimate('ann'), consents: { bob: [consent('news', false)] } });

    expect(await syncAll(twenty, brevo)).toEqual({ ...done, updated: 2 });
    expect(state.contacts).toEqual({
      [ANN]: { listIds: [12], attributes: {} },
      [BOB]: { listIds: [], attributes: { CONSENT_NIEUWSBRIEF: false } },
    });
    expect(await syncAll(twenty, brevo)).toEqual(done);
  });

  it('takes off everyone who no longer belongs: left, unknown address, unticked list', async () => {
    const { state, twenty, brevo } = fakeServices({
      people: two,
      members: [...onClimate('ann'), { listId: 'old', personId: 'ann' }],
      lists: [list(), list({ id: 'old', isSynced: false, brevoListId: 13 })],
      contacts: {
        [ANN]: { listIds: [12, 13], attributes: {} },
        [BOB]: { listIds: [12], attributes: {} },
        'gone@example.org': { listIds: [12, 500], attributes: { CONSENT_ACTIES: true } },
        'own@example.org': { listIds: [500], attributes: {} },
      },
    });

    expect(await syncAll(twenty, brevo)).toEqual({ ...done, updated: 3 });
    expect(state.contacts).toMatchObject({
      [ANN]: { listIds: [12] },
      [BOB]: { listIds: [] },
      'gone@example.org': { listIds: [500], attributes: { CONSENT_ACTIES: false } },
      'own@example.org': { listIds: [500], attributes: {} },
    });
  });

  it('does what must go first, and leaves the rest for the next night when time is up', async () => {
    const { state, twenty, brevo } = fakeServices({
      people: two,
      members: onClimate('ann'),
      contacts: { [BOB]: { listIds: [12], attributes: {} } },
    });
    let time = 0;
    const clock = () => time;

    brevo.removeFromList.mockImplementationOnce(async () => {
      state.contacts[BOB] = { listIds: [], attributes: {} };
      time = 1000;
    });

    expect(await syncAll(twenty, brevo, { clock, budgetMs: 1000 })).toEqual({ ...done, updated: 1, postponed: 1 });
    expect(state.contacts[BOB].listIds).toEqual([]);
    expect(state.contacts[ANN]).toBeUndefined();
  });

  it('starts with someone else on another night, so nobody waits forever', async () => {
    const { state, twenty, brevo } = fakeServices({ people: two, members: onClimate('ann', 'bob') });
    let time = 0;

    brevo.upsertContact.mockImplementationOnce(async (body: object) => {
      time = 2000;
      state.contacts[(body as { email: string }).email] = { listIds: [12], attributes: {} };
    });

    expect(await syncAll(twenty, brevo, { clock: () => time, budgetMs: 1000, random: () => 0.9 })).toMatchObject({ postponed: 1 });
    expect(Object.keys(state.contacts)).toEqual([BOB]);
  });

  it('creates the name attributes a Brevo account does not have', async () => {
    const { state, twenty, brevo } = fakeServices({ members: onClimate('ann') });

    await syncPerson(twenty, brevo, 'ann');
    expect(state.attributes).toMatchObject({ FIRSTNAME: 'text', LASTNAME: 'text' });
  });

  it('waits for the rate limit and tries the same person again', async () => {
    const { state, twenty, brevo } = fakeServices({ members: onClimate('ann') });
    const sleep = vi.fn(async () => undefined);

    brevo.upsertContact.mockRejectedValueOnce(new BrevoError('busy', 429, 2));

    expect(await syncAll(twenty, brevo, { sleep })).toEqual({ ...done, updated: 1 });
    expect(sleep).toHaveBeenCalledWith(2000);
    expect(state.contacts[ANN].listIds).toEqual([12]);
  });

  it('stops when the rate limit lasts too long', async () => {
    const { twenty, brevo } = fakeServices({ people: two, members: onClimate('ann', 'bob') });

    brevo.upsertContact.mockRejectedValue(new BrevoError('busy', 429, 3000));

    expect(await syncAll(twenty, brevo)).toEqual({ ...done, postponed: 2 });
  });

  it('makes a new Brevo list for one that was deleted in Brevo', async () => {
    const { state, twenty, brevo } = fakeServices({ members: onClimate('ann') });

    brevo.hasList.mockResolvedValue(false);

    expect(await syncAll(twenty, brevo)).toEqual({ ...done, updated: 1 });
    expect(state.lists[0].brevoListId).toBe(99);
    expect(state.contacts[ANN].listIds).toEqual([99]);
  });

  it('logs a refusal without the text of the error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { twenty, brevo } = fakeServices({ members: onClimate('ann') });

    log.mockClear();
    brevo.upsertContact.mockRejectedValueOnce(new BrevoError(`invalid ${ANN}`, 400));
    await syncAll(twenty, brevo);
    expect(log.mock.calls).toEqual([['Brevo sync failed for person ann:', 'status 400']]);
  });

  it('counts a contact Brevo refuses and a list that cannot be prepared, and goes on', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const { state, twenty, brevo } = fakeServices({
      people: two,
      members: onClimate('ann', 'bob'),
      lists: [list({ id: 'new', brevoListId: null }), list()],
    });

    brevo.createList.mockRejectedValueOnce(new BrevoError('down', 500));
    brevo.upsertContact.mockRejectedValueOnce(new BrevoError('invalid', 400));

    expect(await syncAll(twenty, brevo, { random: () => 0 })).toEqual({ lists: 2, updated: 1, failed: 1, failedLists: 1, postponed: 0 });
    expect(state.contacts[BOB].listIds).toEqual([12]);
  });
});
