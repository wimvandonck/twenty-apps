import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordDestroyEvent } from 'twenty-sdk/define';

import { releaseAddress } from 'src/utils/release-address.util';
import { withBrevo } from 'src/utils/with-brevo.util';

type Person = { emails?: { primaryEmail?: string | null } | null };

// The same for a person destroyed without being deleted first.
const handler = async (event: DatabaseEventPayload<ObjectRecordDestroyEvent<Person>>) => {
  const address = event.properties.before?.emails?.primaryEmail;

  return address ? withBrevo((twenty, brevo) => releaseAddress(twenty, brevo, address)) : { released: false };
};

export default defineLogicFunction({
  universalIdentifier: '5f237aff-62e5-449f-bb65-4ef8e8f20666',
  name: 'on-person-destroyed',
  description: 'Takes a destroyed person off the Brevo lists and clears their consents there',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'person.destroyed' },
});
