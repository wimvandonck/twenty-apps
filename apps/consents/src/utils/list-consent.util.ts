import { CONFIRMATION_VALIDITY_MS } from 'src/constants/confirmation-validity';
import { REST_CONCURRENCY } from 'src/constants/hourly-run';
import { fetchPersonConsents } from 'src/twenty-client/fetch-person-consents';
import { removeMember, setListMembership } from 'src/twenty-client/set-list-membership';
import { type ConsentAction } from 'src/types/consent-action';
import { type ConsentStatus } from 'src/types/consent-status';
import { type Memo } from 'src/types/memo';
import { type RecordStore, type StoredRecord } from 'src/types/record-store';
import { compareChanges } from 'src/utils/change-time.util';
import { combineStatuses } from 'src/utils/combine-statuses.util';
import { deriveStatus } from 'src/utils/derive-status.util';
import { isTransientError } from 'src/utils/is-transient-error.util';
import { mapWithConcurrency } from 'src/utils/map-with-concurrency.util';

// Twenty's own campaigns go to every member of a list and do not look at
// consent. So only people with a granted consent may be on a list that requires
// an email type. Who joins without one is taken off, and joins once they consent.

// Someone who joined moments ago is seen to by the function that reacts to it.
const SETTLED_AFTER_MS = 5 * 60_000;
const EVERYONE = { limit: 1_000_000 };

type Pair = { listId: string; personId: string };

const waitingKey = ({ listId, personId }: Pair) => `waiting:${listId}:${personId}`;

const fetchConsent = async (store: RecordStore, personId: string, emailTypeId: string) => {
  const consents = await fetchPersonConsents(store, personId, emailTypeId);

  return {
    status: combineStatuses(consents.map(({ status }) => status)),
    isWaiting: consents.some(({ status }) => status === 'PENDING'),
    withdrawnAt: Math.max(0, ...consents.map((consent) => Date.parse(consent.withdrawnAt ?? '') || 0)),
  };
};

type Consent = Awaited<ReturnType<typeof fetchConsent>>;

// Puts someone who consented on a list they joined before that. A list from
// before a withdrawal, or from longer ago than a confirmation link works, does
// not come back.
const joinIfWaiting = async (store: RecordStore, memo: Memo, pair: Pair, consent: Consent, now: number): Promise<boolean> => {
  const since = await memo.get<number>(waitingKey(pair));

  if (since === null) {
    return false;
  }

  const counts = since > consent.withdrawnAt && now - since < CONFIRMATION_VALIDITY_MS;

  if (counts) {
    await setListMembership(store, pair.listId, pair.personId, true);
  }

  await memo.delete(waitingKey(pair));

  return counts;
};

// After a consent changed: puts the person on the lists that waited for it, or
// takes them off every list that requires it.
export const settleListsOfPerson = async (
  store: RecordStore,
  memo: Memo,
  personId: string,
  emailTypeId: string,
  now: number,
  // The hourly run also sees who joined without the function noticing, so
  // there the date someone joined counts as the date they chose the list.
  { countsJoinDate = false }: { countsJoinDate?: boolean } = {},
): Promise<{ joined: number; left: number }> => {
  const lists = await store.find('messageLists', { requiredEmailTypeId: emailTypeId });
  const result = { joined: 0, left: 0 };

  if (lists.length === 0) {
    return result;
  }

  const consent = await fetchConsent(store, personId, emailTypeId);

  if (consent.status === 'GRANTED') {
    for (const { id: listId } of lists) {
      if (await joinIfWaiting(store, memo, { listId, personId }, consent, now)) {
        result.joined += 1;
      }
    }

    return result;
  }

  for (const member of await store.find('messageListMembers', { personId, listId: lists.map(({ id }) => id) })) {
    const joinedAt = countsJoinDate && consent.status !== 'WITHDRAWN' ? Date.parse(String(member.createdAt ?? '')) || 0 : 0;
    const since = consent.isWaiting ? now : joinedAt;

    if (since > consent.withdrawnAt && now - since < CONFIRMATION_VALIDITY_MS) {
      await memo.set(waitingKey({ listId: String(member.listId), personId }), since);
    }

    await removeMember(store, member.id);
    result.left += 1;
  }

  return result;
};

// Puts people whose consent is granted by now on the lists that still wait for
// it, because the function that reacts to the consent did not manage to.
export const joinWaitingLists = async (store: RecordStore, memo: Memo, consents: StoredRecord[], now: number): Promise<void> => {
  const granted = consents.filter(({ status }) => status === 'GRANTED');
  const emailTypeIds = [...new Set(granted.map(({ emailTypeId }) => String(emailTypeId ?? '')))].filter((id) => id !== '');

  if (emailTypeIds.length === 0) {
    return;
  }

  const lists = await store.find('messageLists', { requiredEmailTypeId: emailTypeIds });

  await mapWithConcurrency(granted, REST_CONCURRENCY, async ({ personId, emailTypeId }) => {
    for (const { id: listId } of lists.filter((list) => list.requiredEmailTypeId === emailTypeId)) {
      if ((await memo.get<number>(waitingKey({ listId, personId: String(personId) }))) === null) {
        continue;
      }

      try {
        await settleListsOfPerson(store, memo, String(personId), String(emailTypeId), now);
      } catch (error) {
        if (isTransientError(error)) {
          throw error;
        }

        console.error(`Person ${String(personId)} could not be put on a list`, error instanceof Error ? error.message : error);
      }

      return;
    }
  });
};

// After someone joined a list: they stay with consent, and otherwise wait for
// it. The wait is written first and the consent read again at the end, so a
// consent given in the meantime is not missed.
export const settleNewMember = async (store: RecordStore, memo: Memo, pair: Pair, now: number): Promise<'stays' | 'waits'> => {
  const list = await store.findOne('messageLists', pair.listId);
  const emailTypeId = typeof list?.requiredEmailTypeId === 'string' ? list.requiredEmailTypeId : '';

  if (emailTypeId === '') {
    return 'stays';
  }

  const consent = await fetchConsent(store, pair.personId, emailTypeId);

  if (consent.status !== 'GRANTED') {
    await memo.set(waitingKey(pair), now);
    await setListMembership(store, pair.listId, pair.personId, false);
  }

  const latest = consent.status === 'GRANTED' ? consent : await fetchConsent(store, pair.personId, emailTypeId);

  if (latest.status !== 'GRANTED') {
    return 'waits';
  }

  await joinIfWaiting(store, memo, pair, latest, now);

  return 'stays';
};

// Whether the history of someone's consents says granted while the consent
// itself is still behind, as during an import. The hourly run corrects that one
// later; the person stays on the list until then.
const isGrantedInHistory = async (store: RecordStore, consents: StoredRecord[]): Promise<boolean> => {
  if (consents.length === 0 || consents.some(({ status }) => status === 'WITHDRAWN')) {
    return false;
  }

  const changes = await store.find('consentChanges', { consentId: consents.map(({ id }) => id) });
  const derived = consents.map(({ id }) =>
    deriveStatus(changes.filter(({ consentId }) => consentId === id).sort(compareChanges).map(({ action }) => action as ConsentAction)),
  );

  return combineStatuses(derived) === 'GRANTED';
};

// Takes everyone without consent off the lists that require it. This catches
// what the functions above missed, people who were on a list before it required
// consent, and people whose consents changed by merging.
export const settleAllLists = async (
  store: RecordStore,
  memo: Memo,
  now: number,
  { stopAt, clock = Date.now }: { stopAt: number; clock?: () => number },
): Promise<number> => {
  const lists = (await store.find('messageLists', {})).filter(
    ({ requiredEmailTypeId }) => typeof requiredEmailTypeId === 'string' && requiredEmailTypeId !== '',
  );
  const settledBefore = new Date(now - SETTLED_AFTER_MS).toISOString();
  let left = 0;

  for (const emailTypeId of new Set(lists.map((list) => String(list.requiredEmailTypeId)))) {
    if (clock() >= stopAt) {
      break;
    }

    const listIds = lists.filter((list) => list.requiredEmailTypeId === emailTypeId).map(({ id }) => id);
    const members = (await store.find('messageListMembers', { listId: listIds }, EVERYONE)).filter(
      ({ personId, createdAt }) => typeof personId === 'string' && personId !== '' && String(createdAt ?? '') <= settledBefore,
    );

    if (members.length === 0) {
      continue;
    }

    const consentsByPerson = new Map<string, StoredRecord[]>();

    for (const consent of await store.find('consents', { emailTypeId }, EVERYONE)) {
      const personId = String(consent.personId);

      consentsByPerson.set(personId, [...(consentsByPerson.get(personId) ?? []), consent]);
    }

    const statusOf = (personId: string) =>
      combineStatuses((consentsByPerson.get(personId) ?? []).map(({ status }) => status as ConsentStatus | null));

    const without = new Set(members.map(({ personId }) => String(personId)).filter((personId) => statusOf(personId) !== 'GRANTED'));

    // The consent is read again for each: much can change during a long run.
    await mapWithConcurrency([...without], REST_CONCURRENCY, async (personId) => {
      if (clock() >= stopAt) {
        return;
      }

      try {
        if (await isGrantedInHistory(store, consentsByPerson.get(personId) ?? [])) {
          return;
        }

        const result = await settleListsOfPerson(store, memo, personId, emailTypeId, now, { countsJoinDate: true });

        left += result.left;
      } catch (error) {
        if (isTransientError(error)) {
          throw error;
        }

        console.error(`Person ${personId} could not be taken off a list`, error instanceof Error ? error.message : error);
      }
    });
  }

  return left;
};
