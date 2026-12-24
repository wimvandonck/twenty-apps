import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordDeleteEvent } from 'twenty-sdk/define';

import { syncPerson } from 'src/utils/sync-person.util';
import { withBrevo } from 'src/utils/with-brevo.util';

// A deleted consent no longer counts, so its lists and attribute go.
const handler = async (event: DatabaseEventPayload<ObjectRecordDeleteEvent<{ personId?: string | null }>>) => {
  const personId = event.properties.before?.personId;

  return personId ? withBrevo((twenty, brevo) => syncPerson(twenty, brevo, personId)) : { synced: false };
};

export default defineLogicFunction({
  universalIdentifier: '7ace576a-fa38-41ac-8ffe-693cb0310f38',
  name: 'on-consent-deleted',
  description: 'Takes a deleted consent off the Brevo contact',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'consent.deleted' },
});
