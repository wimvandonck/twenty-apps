import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordDeleteEvent } from 'twenty-sdk/define';
import { kv } from 'twenty-sdk/logic-function';

import { createRecordStore } from 'src/twenty-client/create-record-store';
import { settleListsOfPerson } from 'src/utils/list-consent.util';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { retrying } from 'src/utils/retrying.util';

type Consent = { personId?: string | null; emailTypeId?: string | null };

// Without the consent record nothing proves the consent, so the person leaves
// the lists that require it.
const handler = async (event: DatabaseEventPayload<ObjectRecordDeleteEvent<Consent>>) => {
  const { personId, emailTypeId } = event.properties.before ?? {};

  if (!personId || !emailTypeId || !readAppConfigOrNull()) {
    return { checked: false };
  }

  await retrying(() => settleListsOfPerson(createRecordStore(), kv, personId, emailTypeId, Date.now()));

  return { checked: true };
};

export default defineLogicFunction({
  universalIdentifier: '2662d0c1-4414-431b-8d77-5daff76d5ebf',
  name: 'on-consent-deleted',
  description: 'Takes someone whose consent was deleted off the lists that require it',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'consent.deleted' },
});
