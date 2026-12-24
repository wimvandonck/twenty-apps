import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';
import { kv } from 'twenty-sdk/logic-function';

import { createRecordStore } from 'src/twenty-client/create-record-store';
import { handleStatusEdit } from 'src/utils/handle-status-edit.util';
import { settleListsOfPerson } from 'src/utils/list-consent.util';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { retrying } from 'src/utils/retrying.util';

type Consent = { status?: string | null; updatedAt?: string | null; personId?: string | null; emailTypeId?: string | null };

// A status edited by hand in Twenty is logged as a manual change. Whatever
// changed the status, the lists that require the consent follow it.
const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<Consent>>) => {
  if (event.properties.before?.status === event.properties.after?.status) {
    return { checked: false };
  }

  const after = event.properties.after;

  const config = readAppConfigOrNull();

  if (!config) {
    return { checked: false };
  }

  const store = createRecordStore();

  await retrying(async () => {
    await handleStatusEdit(store, config, event.recordId, Date.now(), {
      status: after?.status ?? null,
      updatedAt: after?.updatedAt ?? null,
    });

    if (after?.personId && after.emailTypeId) {
      await settleListsOfPerson(store, kv, after.personId, after.emailTypeId, Date.now());
    }
  });

  return { checked: true };
};

export default defineLogicFunction({
  universalIdentifier: '7e08a1f5-c19f-4862-9439-e1fe13236568',
  name: 'on-consent-status-updated',
  description: 'Logs a consent status changed by hand as a manual change and updates the lists that require the consent',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'consent.updated', updatedFields: ['status'] },
});
