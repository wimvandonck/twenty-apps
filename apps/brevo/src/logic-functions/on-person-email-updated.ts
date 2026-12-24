import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { releaseAddress } from 'src/utils/release-address.util';
import { normalizeEmail } from 'src/utils/normalize-email.util';
import { syncPerson } from 'src/utils/sync-person.util';
import { withBrevo } from 'src/utils/with-brevo.util';

type Person = { emails?: { primaryEmail?: string | null } | null };

// Someone with a new address moves to another Brevo contact; the old one must not keep getting mail.
const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<Person>>) => {
  const before = event.properties.before?.emails?.primaryEmail ?? '';
  const after = event.properties.after?.emails?.primaryEmail ?? '';

  if (normalizeEmail(before) === normalizeEmail(after)) {
    return { synced: false };
  }

  return withBrevo(async (twenty, brevo) => {
    const released = await releaseAddress(twenty, brevo, before);

    return { ...released, ...(await syncPerson(twenty, brevo, event.recordId)) };
  });
};

export default defineLogicFunction({
  universalIdentifier: '68c2a09d-730b-48c7-b863-9c89cc179da2',
  name: 'on-person-email-updated',
  description: 'Moves a person whose email changed to another Brevo contact',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'person.updated', updatedFields: ['emails'] },
});
