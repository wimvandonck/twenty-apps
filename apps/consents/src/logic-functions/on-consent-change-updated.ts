import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { createRecordStore } from 'src/twenty-client/create-record-store';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { reconcileConsent } from 'src/utils/reconcile-consent.util';
import { retrying } from 'src/utils/retrying.util';

type ChangeRecord = { consentId?: string | null };

// A change added by hand in Twenty starts empty and is filled in field by
// field, so the consent also follows what is filled in later.
const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<ChangeRecord>>) => {
  const { before, after } = event.properties;
  const consentIds = [...new Set([before?.consentId, after?.consentId])].filter((id): id is string => Boolean(id));
  const config = readAppConfigOrNull();

  if (!config) {
    return { updated: 0 };
  }

  let updated = 0;

  for (const consentId of consentIds) {
    updated += (await retrying(() => reconcileConsent(createRecordStore(), config, consentId, Date.now()))) ? 1 : 0;
  }

  return { updated };
};

export default defineLogicFunction({
  universalIdentifier: 'bf54e9de-6662-4f86-b45a-c44b6e802fc5',
  name: 'on-consent-change-updated',
  description: 'Keeps the status of a consent equal to its changes when one is filled in or corrected',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'consentChange.updated', updatedFields: ['action', 'consentId', 'occurredAt'] },
});
