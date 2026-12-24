import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordCreateEvent } from 'twenty-sdk/define';

import { restRecords } from 'src/twenty-client/rest-records';
import { fillMembership } from 'src/utils/fill-membership.util';
import { retrying } from 'src/utils/retrying.util';
import { today } from 'src/utils/today.util';

// A new membership gets a name, a start, an end and an amount from its type.
const handler = async (event: DatabaseEventPayload<ObjectRecordCreateEvent<Record<string, unknown>>>) =>
  retrying(() => fillMembership(restRecords(), event.recordId, today()));

export default defineLogicFunction({
  universalIdentifier: '6cfcbb37-644e-4195-9379-179fc1e148fa',
  name: 'on-membership-created',
  description: 'Fills the name, period and amount of a new membership from its type',
  timeoutSeconds: 20,
  handler,
  databaseEventTriggerSettings: { eventName: 'membership.created' },
});
