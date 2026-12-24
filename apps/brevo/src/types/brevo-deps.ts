export type PersonContact = {
  id: string;
  email: string | null;
  firstName: string;
  lastName: string;
  // The person's own link to the preferences page of the Consents app.
  preferencesUrl: string | null;
};

export type PersonConsent = { emailTypeId: string; emailTypeName: string; isGranted: boolean };

export type SyncedList = {
  id: string;
  name: string;
  isSynced: boolean;
  brevoListId: number | null;
  // The email type a member needs consent for, set by the Consents app.
  requiredEmailTypeId: string | null;
};

// What the flows need from Twenty.
export type TwentyDeps = {
  getPerson: (personId: string) => Promise<PersonContact | null>;
  getPeople: () => Promise<PersonContact[]>;
  getConsents: (personId: string) => Promise<PersonConsent[]>;
  // Person id -> consents, for everyone with a consent.
  getConsentsByPerson: () => Promise<Map<string, PersonConsent[]>>;
  getEmailTypeNames: () => Promise<string[]>;
  getEmailTypeIds: () => Promise<string[]>;
  // Read fresh; getLists is read once per run.
  getList: (listId: string) => Promise<SyncedList | null>;
  getLists: () => Promise<SyncedList[]>;
  setBrevoListId: (listId: string, brevoListId: number | null) => Promise<void>;
  // Unticks the list's sync checkbox.
  stopSync: (listId: string) => Promise<void>;
  getMemberPersonIds: (listId: string) => Promise<string[]>;
  getMemberListIds: (personId: string) => Promise<string[]>;
  findPersonIdsByEmail: (email: string) => Promise<string[]>;
  withdrawAllConsents: (personId: string) => Promise<void>;
  getListsByBrevoIds: (brevoListIds: number[]) => Promise<SyncedList[]>;
  removeMembership: (listId: string, personId: string) => Promise<void>;
};

export type BrevoContact = { email: string; listIds: number[]; attributes: Record<string, unknown> };

// What the flows need from Brevo.
export type BrevoDeps = {
  ensureAttribute: (name: string, type: 'boolean' | 'text') => Promise<void>;
  // With the ids in use, it first takes an empty list of that name in the
  // app's folder that a run that was cut off left behind.
  createList: (name: string, usedIds?: number[]) => Promise<number>;
  hasList: (brevoListId: number) => Promise<boolean>;
  deleteList: (brevoListId: number) => Promise<void>;
  getContact: (email: string) => Promise<BrevoContact | null>;
  getContacts: () => Promise<BrevoContact[]>;
  upsertContact: (body: object) => Promise<void>;
  removeFromList: (brevoListId: number, emails: string[]) => Promise<void>;
};
