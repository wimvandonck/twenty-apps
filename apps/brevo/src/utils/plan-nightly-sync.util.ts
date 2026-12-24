import { type BrevoContact, type PersonConsent, type PersonContact, type SyncedList } from 'src/types/brevo-deps';
import { buildContactUpsert } from 'src/utils/build-contact-upsert.util';
import { normalizeEmail } from 'src/utils/normalize-email.util';
import { surplusInBrevo } from 'src/utils/surplus-in-brevo.util';
import { wantedContact } from 'src/utils/wanted-contact.util';

export type NightlyStep = { kind: 'person'; personId: string } | { kind: 'address'; email: string };

type Snapshot = {
  contacts: BrevoContact[];
  lists: SyncedList[];
  people: PersonContact[];
  consentsByPerson: Map<string, PersonConsent[]>;
  listIdsByPerson: Map<string, string[]>;
  emailTypeNames: string[];
  // Where in the queue to start, from 0 to 1.
  startAt?: number;
};

// Compares Brevo with Twenty and says who needs work. What must go from Brevo
// comes first, so a night that is cut short has done that. The others start
// at another place each night: people Brevo never stores exactly as sent
// would otherwise keep everyone behind them waiting.
export const planNightlySync = (snapshot: Snapshot): NightlyStep[] => {
  const { lists, emailTypeNames } = snapshot;
  const contacts = new Map(snapshot.contacts.map((contact) => [normalizeEmail(contact.email), contact]));
  const surplusSteps: NightlyStep[] = [];
  const otherSteps: NightlyStep[] = [];
  const addresses = new Set<string>();

  for (const person of snapshot.people) {
    if (!person.email) {
      continue;
    }

    const email = normalizeEmail(person.email);
    const consents = snapshot.consentsByPerson.get(person.id) ?? [];
    const wanted = wantedContact({ consents, memberListIds: snapshot.listIdsByPerson.get(person.id) ?? [], lists });
    const contact = contacts.get(email) ?? null;
    const brevoListIds = wanted.lists.flatMap(({ brevoListId }) => (brevoListId === null ? [] : [brevoListId]));
    const surplus = surplusInBrevo(contact, { attributes: wanted.attributes, brevoListIds }, lists, emailTypeNames);
    const step: NightlyStep = { kind: 'person', personId: person.id };

    addresses.add(email);

    if (surplus.brevoListIds.length > 0 || surplus.attributes.length > 0) {
      surplusSteps.push(step);
      continue;
    }

    // People this app never wrote and has no reason to write.
    if (consents.length === 0 && wanted.lists.length === 0) {
      continue;
    }

    const { attributes } = buildContactUpsert({ ...person, email, consents: wanted.attributes, listIds: [] });
    const isComplete =
      contact !== null &&
      wanted.lists.every(({ brevoListId }) => brevoListId !== null && contact.listIds.includes(brevoListId)) &&
      Object.entries(attributes).every(([name, value]) => contact.attributes[name] === value);

    if (!isComplete) {
      otherSteps.push(step);
    }
  }

  for (const [email, contact] of contacts) {
    const surplus = surplusInBrevo(contact, { attributes: {}, brevoListIds: [] }, lists, emailTypeNames);

    if (!addresses.has(email) && (surplus.brevoListIds.length > 0 || surplus.attributes.length > 0)) {
      surplusSteps.push({ kind: 'address', email });
    }
  }

  const start = Math.floor((snapshot.startAt ?? 0) * otherSteps.length);

  return [...surplusSteps, ...otherSteps.slice(start), ...otherSteps.slice(0, start)];
};
