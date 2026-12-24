import { RestApiClient } from 'twenty-client-sdk/rest';

import { type PersonConsent, type PersonContact, type SyncedList, type TwentyDeps } from 'src/types/brevo-deps';
import { fetchAllPages, type PageGetter } from 'src/utils/fetch-all-pages.util';
import { isNotFoundError } from 'src/utils/is-not-found-error.util';
import { isRateLimited } from 'src/utils/is-transient-error.util';
import { escapeLike, pickPeopleByEmail } from 'src/utils/pick-people-by-email.util';

const RATE_LIMIT_PAUSE_MS = 10_000;

// Without stopWaitingAt, a read refused by the rate limit fails at once.
export type Patience = { stopWaitingAt?: number; clock?: () => number; sleep?: (ms: number) => Promise<unknown> };

type Row = { id: string } & Record<string, unknown>;

// The workspace's own checkbox for lists to sync has one of these names.
const SYNC_FIELDS = ['syncMetBrevo', 'syncWithBrevo'];

const toList = (row: Row): SyncedList => ({
  id: row.id,
  name: typeof row.name === 'string' ? row.name : '',
  isSynced: SYNC_FIELDS.some((field) => row[field] === true),
  brevoListId: typeof row.brevoListId === 'number' ? row.brevoListId : null,
  requiredEmailTypeId:
    typeof row.requiredEmailTypeId === 'string' && row.requiredEmailTypeId !== '' ? row.requiredEmailTypeId : null,
});

const toPerson = (row: Row): PersonContact => {
  const name = (row.name ?? {}) as { firstName?: string; lastName?: string };
  const email = (row.emails as { primaryEmail?: string } | undefined)?.primaryEmail;

  return {
    id: row.id,
    email: email && email !== '' ? email : null,
    firstName: name.firstName ?? '',
    lastName: name.lastName ?? '',
    preferencesUrl: typeof row.preferencesUrl === 'string' && row.preferencesUrl !== '' ? row.preferencesUrl : null,
  };
};

// The people, consents and lists the sync reads, over Twenty's REST API.
export const createTwentyDeps = (
  client: RestApiClient = new RestApiClient(),
  { stopWaitingAt = 0, clock = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: Patience = {},
): TwentyDeps => {
  // Twenty allows about 100 requests a minute per workspace, fewer than the
  // nightly run needs to read a large one.
  const get: PageGetter = async (path, query) => {
    for (;;) {
      try {
        return await client.get(path, { query });
      } catch (error) {
        if (!isRateLimited(error) || clock() + RATE_LIMIT_PAUSE_MS > stopWaitingAt) {
          throw error;
        }

        await sleep(RATE_LIMIT_PAUSE_MS);
      }
    }
  };
  // Every matching record, past the 200 one call returns.
  const list = (namePlural: string, filter?: string, max?: number): Promise<Row[]> =>
    fetchAllPages<Row>(get, `/rest/${namePlural}`, filter ? { filter } : {}, max);
  const one = async (namePlural: string, id: string): Promise<Row | null> => {
    try {
      return Object.values((await client.get<{ data: Record<string, Row | null> }>(`/rest/${namePlural}/${id}`)).data)[0] ?? null;
    } catch (error) {
      if (isNotFoundError(error)) {
        return null;
      }

      throw error;
    }
  };
  // Email type id -> name, read once per run. A failed read is not kept.
  let emailTypeNames: Promise<Map<string, unknown>> | undefined;
  const getEmailTypeNames = () => {
    emailTypeNames ??= list('emailTypes')
      .then((types) => new Map(types.map((type) => [type.id, type.name])))
      .catch((error: unknown) => {
        emailTypeNames = undefined;
        throw error;
      });

    return emailTypeNames;
  };

  // The lists, read once per run and again after one got its Brevo list.
  let lists: Promise<SyncedList[]> | undefined;
  // One consent per person and email type. Someone can have several after two
  // people were merged; as in the Consents app, a withdrawal on one counts.
  const toConsents = async (rows: Row[]): Promise<Map<string, PersonConsent[]>> => {
    const names = rows.length > 0 ? await getEmailTypeNames() : new Map<string, unknown>();
    const byPerson = new Map<string, PersonConsent[]>();
    const withdrawn = new Set(rows.filter(({ status }) => status === 'WITHDRAWN').map((row) => `${row.personId}:${row.emailTypeId}`));

    for (const row of rows) {
      const personId = String(row.personId);
      const emailTypeId = String(row.emailTypeId);
      const emailTypeName = names.get(emailTypeId);
      const consents = byPerson.get(personId) ?? [];
      const isGranted = row.status === 'GRANTED' && !withdrawn.has(`${personId}:${emailTypeId}`);
      const known = consents.find((consent) => consent.emailTypeId === emailTypeId);

      if (known) {
        known.isGranted ||= isGranted;
      } else if (typeof emailTypeName === 'string') {
        byPerson.set(personId, [...consents, { emailTypeId, emailTypeName, isGranted }]);
      }
    }

    return byPerson;
  };

  return {
    getPerson: async (personId) => {
      const person = await one('people', personId);

      return person ? toPerson(person) : null;
    },
    getPeople: async () => (await list('people')).map(toPerson),
    getConsents: async (personId) => [...(await toConsents(await list('consents', `personId[eq]:"${personId}"`))).values()].flat(),
    getConsentsByPerson: async () => toConsents(await list('consents')),
    getEmailTypeNames: async () =>
      [...(await getEmailTypeNames()).values()].filter((name): name is string => typeof name === 'string'),
    getEmailTypeIds: async () => [...(await getEmailTypeNames()).keys()],
    getList: async (listId) => {
      const row = await one('messageLists', listId);

      return row ? toList(row) : null;
    },
    getLists: () => {
      lists ??= list('messageLists')
        .then((rows) => rows.map(toList))
        .catch((error: unknown) => {
          lists = undefined;
          throw error;
        });

      return lists;
    },
    setBrevoListId: async (listId, brevoListId) => {
      await client.patch(`/rest/messageLists/${listId}`, { brevoListId });
      lists = undefined;
    },
    stopSync: async (listId) => {
      const row = await one('messageLists', listId);
      const ticked = SYNC_FIELDS.filter((field) => row?.[field] === true);

      if (ticked.length > 0) {
        await client.patch(`/rest/messageLists/${listId}`, Object.fromEntries(ticked.map((field) => [field, false])));
      }

      lists = undefined;
    },
    getMemberPersonIds: async (listId) =>
      (await list('messageListMembers', `listId[eq]:"${listId}"`)).map((member) => String(member.personId)),
    getMemberListIds: async (personId) =>
      (await list('messageListMembers', `personId[eq]:"${personId}"`)).map((member) => String(member.listId)),
    findPersonIdsByEmail: async (email) =>
      pickPeopleByEmail(await list('people', `emails.primaryEmail[ilike]:"${escapeLike(email.replace(/"/g, ''))}"`), email),
    withdrawAllConsents: async (personId) => {
      const active = (await list('consents', `personId[eq]:"${personId}"`)).filter(
        (consent) => consent.status === 'GRANTED' || consent.status === 'PENDING',
      );

      if (active.length > 0) {
        await client.post('/s/consents/changes', {
          personId,
          changes: [...new Set(active.map(({ emailTypeId }) => emailTypeId))].map((emailTypeId) => ({
            emailTypeId,
            action: 'WITHDRAWN',
            source: 'BREVO',
            note: 'Unsubscribed in Brevo',
          })),
        });
      }
    },
    getListsByBrevoIds: async (brevoListIds) =>
      (await list('messageLists')).map(toList).filter((entry) => entry.brevoListId !== null && brevoListIds.includes(entry.brevoListId)),
    removeMembership: async (listId, personId) => {
      for (const member of await list('messageListMembers', `listId[eq]:"${listId}",personId[eq]:"${personId}"`)) {
        // Without soft_delete Twenty destroys the record, which the app's role does not allow.
        // The Consents app may have taken the person off the list a moment earlier.
        await client.delete(`/rest/messageListMembers/${member.id}`, { query: { soft_delete: true } }).catch((error: unknown) => {
          if (!isNotFoundError(error)) {
            throw error;
          }
        });
      }
    },
  };
};
