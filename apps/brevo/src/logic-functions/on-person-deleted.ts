import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordDeleteEvent } from 'twenty-sdk/define';

import { releaseAddress } from 'src/utils/release-address.util';
import { withBrevo } from 'src/utils/with-brevo.util';

type Person = { emails?: { primaryEmail?: string | null } | null };

// A deleted person leaves the Brevo lists and loses the consents there.
const handler = async (event: DatabaseEventPayload<ObjectRecordDeleteEvent<Person>>) => {
  const address = event.properties.before?.emails?.primaryEmail;

  return address ? withBrevo((twenty, brevo) => releaseAddress(twenty, brevo, address)) : { released: false };
};

export default defineLogicFunction({
  universalIdentifier: 'a3b9fbe4-c815-48a4-9fc6-01732e605966',
  name: 'on-person-deleted',
  description: 'Takes a deleted person off the Brevo lists and clears their consents there',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'person.deleted' },
});
