import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { createRecordStore } from 'src/twenty-client/create-record-store';
import { buildPreferencesUrl } from 'src/utils/build-preferences-url.util';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { retrying } from 'src/utils/retrying.util';

// Puts a person's own link back when an import, a merge or an edit gave them
// another one: with someone else's link they would change that person's choices.
const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<{ preferencesUrl?: string | null }>>) => {
  const config = readAppConfigOrNull();
  const own = config && buildPreferencesUrl(config.publicBaseUrl, event.recordId, config.signingSecret);

  if (!own || event.properties.after?.preferencesUrl === own) {
    return { updated: false };
  }

  await retrying(() => createRecordStore().update('people', event.recordId, { preferencesUrl: own }));

  return { updated: true };
};

export default defineLogicFunction({
  universalIdentifier: 'c1a599ed-8d33-4a42-8f55-06cfd51e7b10',
  name: 'on-preferences-link-updated',
  description: 'Puts back the link to the preferences page of a person when it is changed',
  timeoutSeconds: 20,
  handler,
  databaseEventTriggerSettings: { eventName: 'person.updated', updatedFields: ['preferencesUrl'] },
});
