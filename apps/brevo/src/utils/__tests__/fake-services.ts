import { vi } from 'vitest';

import { type BrevoContact, type BrevoDeps, type PersonConsent, type SyncedList, type TwentyDeps } from 'src/types/brevo-deps';

export type FakeState = {
  people: Record<string, { email: string | null; firstName?: string; lastName?: string; preferencesUrl?: string }>;
  consents: Record<string, PersonConsent[]>;
  members: Array<{ listId: string; personId: string }>;
  lists: SyncedList[];
  contacts: Record<string, Omit<BrevoContact, 'email'>>;
  attributes: Record<string, string>;
  emailTypeIds: string[];
};

export const consent = (emailTypeId: 'news' | 'actions', isGranted: boolean): PersonConsent => ({
  emailTypeId,
  emailTypeName: emailTypeId === 'news' ? 'Nieuwsbrief' : 'Acties',
  isGranted,
});

export const list = (overrides: Partial<SyncedList> = {}): SyncedList => ({
  id: 'climate',
  name: 'Klimaat',
  isSynced: true,
  brevoListId: 12,
  requiredEmailTypeId: null,
  ...overrides,
});

type Mocked<T> = { [K in keyof T]: T[K] & ReturnType<typeof vi.fn> };

// Twenty and Brevo in memory, so a test looks at what Brevo ends up with.
export const fakeServices = (initial: Partial<FakeState> = {}) => {
  const state: FakeState = {
    people: { ann: { email: 'ann@example.org', firstName: 'Ann', lastName: 'Peeters' } },
    consents: {},
    members: [],
    lists: [list()],
    contacts: {},
    attributes: {},
    emailTypeIds: ['news', 'actions'],
    ...initial,
  };
  const person = (id: string) => {
    const found = state.people[id];

    return found
      ? { id, email: found.email, firstName: found.firstName ?? '', lastName: found.lastName ?? '', preferencesUrl: found.preferencesUrl ?? null }
      : null;
  };
  let nextListId = 99;
  const twenty: TwentyDeps = {
    getPerson: async (id) => person(id),
    getPeople: async () => Object.keys(state.people).flatMap((id) => person(id) ?? []),
    getConsents: async (id) => [...(state.consents[id] ?? [])],
    getConsentsByPerson: async () => new Map(Object.entries(state.consents)),
    getEmailTypeNames: async () => ['Nieuwsbrief', 'Acties'],
    getEmailTypeIds: async () => state.emailTypeIds,
    getList: async (id) => state.lists.find((entry) => entry.id === id) ?? null,
    getLists: async () => [...state.lists],
    setBrevoListId: async (id, brevoListId) => {
      state.lists = state.lists.map((entry) => (entry.id === id ? { ...entry, brevoListId } : entry));
    },
    stopSync: async (id) => {
      state.lists = state.lists.map((entry) => (entry.id === id ? { ...entry, isSynced: false } : entry));
    },
    getMemberPersonIds: async (id) => state.members.filter(({ listId }) => listId === id).map(({ personId }) => personId),
    getMemberListIds: async (id) => state.members.filter(({ personId }) => personId === id).map(({ listId }) => listId),
    findPersonIdsByEmail: async (email) =>
      Object.keys(state.people).filter((id) => state.people[id].email?.trim().toLowerCase() === email),
    withdrawAllConsents: async () => undefined,
    getListsByBrevoIds: async () => [],
    removeMembership: async () => undefined,
  };
  const brevo: BrevoDeps = {
    ensureAttribute: async (name, type) => {
      state.attributes[name] = type;
    },
    createList: async () => nextListId++,
    findEmptyList: async () => null,
    hasList: async () => true,
    deleteList: async () => undefined,
    getContact: async (email) => (state.contacts[email] ? { email, ...state.contacts[email] } : null),
    getContacts: async () => Object.entries(state.contacts).map(([email, contact]) => ({ email, ...contact })),
    upsertContact: async (body) => {
      const { email, attributes, listIds = [] } = body as { email: string; attributes: object; listIds?: number[] };
      const known = state.contacts[email] ?? { attributes: {}, listIds: [] };

      state.contacts[email] = {
        attributes: { ...known.attributes, ...attributes },
        listIds: [...new Set([...known.listIds, ...listIds])],
      };
    },
    removeFromList: async (brevoListId, emails) => {
      for (const email of emails) {
        const known = state.contacts[email];

        if (known) {
          state.contacts[email] = { ...known, listIds: known.listIds.filter((id) => id !== brevoListId) };
        }
      }
    },
  };
  const spied = <T extends object>(deps: T): Mocked<T> =>
    Object.fromEntries(Object.entries(deps).map(([name, run]) => [name, vi.fn(run)])) as Mocked<T>;

  return { state, twenty: spied(twenty), brevo: spied(brevo) };
};
