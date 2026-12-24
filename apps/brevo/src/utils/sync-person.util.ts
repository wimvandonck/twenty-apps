import { type BrevoDeps, type TwentyDeps } from 'src/types/brevo-deps';
import { buildContactUpsert, PREFERENCES_URL_ATTRIBUTE } from 'src/utils/build-contact-upsert.util';
import { ensureBrevoList } from 'src/utils/ensure-brevo-list.util';
import { normalizeEmail } from 'src/utils/normalize-email.util';
import { surplusInBrevo } from 'src/utils/surplus-in-brevo.util';
import { wantedContact } from 'src/utils/wanted-contact.util';

const MAX_PASSES = 3;

// Makes a person's Brevo contact match Twenty: names, a true or false
// attribute per consent, and exactly the synced lists they may be on. Two
// changes at once start two runs, and the one that read first may write last.
// So a run reads again after writing and starts over when something changed.
export const syncPerson = async (twenty: TwentyDeps, brevo: BrevoDeps, personId: string) => {
  const read = async () => ({
    consents: (await twenty.getConsents(personId)).sort((a, b) => a.emailTypeId.localeCompare(b.emailTypeId)),
    memberListIds: (await twenty.getMemberListIds(personId)).sort(),
  });
  const person = await twenty.getPerson(personId);

  if (!person?.email) {
    return { synced: false };
  }

  const email = normalizeEmail(person.email);
  let current = await read();

  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const lists = await twenty.getLists();
    const wanted = wantedContact({ ...current, lists });
    const contact = await brevo.getContact(email);

    if (contact === null && wanted.lists.length === 0 && current.consents.length === 0) {
      return { synced: false };
    }

    const brevoListIds = wanted.lists.flatMap(({ brevoListId }) => (brevoListId === null ? [] : [brevoListId]));
    const surplus = surplusInBrevo(
      contact,
      { attributes: wanted.attributes, brevoListIds },
      await twenty.getLists(),
      await twenty.getEmailTypeNames(),
    );
    const consents = { ...Object.fromEntries(surplus.attributes.map((name) => [name, false])), ...wanted.attributes };

    // Leaving and the consents come first: they must not wait for a contact
    // or a list Brevo refuses.
    for (const brevoListId of surplus.brevoListIds) {
      await brevo.removeFromList(brevoListId, [email]);
    }

    for (const attribute of Object.keys(consents)) {
      await brevo.ensureAttribute(attribute, 'boolean');
    }

    const upsert = buildContactUpsert({ ...person, email, consents, listIds: [] });

    // An account in another language names these differently.
    for (const attribute of ['FIRSTNAME', 'LASTNAME', PREFERENCES_URL_ATTRIBUTE]) {
      if (attribute in upsert.attributes) {
        await brevo.ensureAttribute(attribute, 'text');
      }
    }

    await brevo.upsertContact(upsert);

    let refused: unknown = null;

    for (const list of wanted.lists) {
      try {
        const brevoListId = await ensureBrevoList(twenty, brevo, list);

        if (!contact?.listIds.includes(brevoListId)) {
          await brevo.upsertContact({ email, listIds: [brevoListId], updateEnabled: true });
        }
      } catch (error) {
        refused ??= error;
      }
    }

    const after = await read();

    if (JSON.stringify(after) === JSON.stringify(current)) {
      if (refused !== null) {
        throw refused;
      }

      return { synced: true };
    }

    current = after;
  }

  throw new Error(`Person ${personId} kept changing while being written to Brevo`);
};
