import { type BrevoDeps, type TwentyDeps } from 'src/types/brevo-deps';
import { normalizeEmail } from 'src/utils/normalize-email.util';
import { surplusInBrevo } from 'src/utils/surplus-in-brevo.util';
import { syncPerson } from 'src/utils/sync-person.util';

// Someone's address changed or the person was deleted: when nobody in Twenty
// has the address any more, its Brevo contact leaves every list kept by this
// app and its consents become false. The contact itself stays in Brevo.
export const releaseAddress = async (twenty: TwentyDeps, brevo: BrevoDeps, address: string) => {
  const email = normalizeEmail(address);

  if (email === '') {
    return { released: false };
  }

  const owners = await twenty.findPersonIdsByEmail(email);

  if (owners.length > 0) {
    for (const personId of owners) {
      await syncPerson(twenty, brevo, personId);
    }

    return { released: false };
  }

  const contact = await brevo.getContact(email);
  const surplus = surplusInBrevo(
    contact,
    { attributes: {}, brevoListIds: [] },
    await twenty.getLists(),
    await twenty.getEmailTypeNames(),
  );

  for (const brevoListId of surplus.brevoListIds) {
    await brevo.removeFromList(brevoListId, [email]);
  }

  if (surplus.attributes.length > 0) {
    await brevo.upsertContact({
      email,
      attributes: Object.fromEntries(surplus.attributes.map((name) => [name, false])),
      updateEnabled: true,
    });
  }

  return { released: surplus.brevoListIds.length > 0 || surplus.attributes.length > 0 };
};
