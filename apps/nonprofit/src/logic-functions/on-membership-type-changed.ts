import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { restRecords } from 'src/twenty-client/rest-records';
import { fillMembership } from 'src/utils/fill-membership.util';
import { retrying } from 'src/utils/retrying.util';
import { today } from 'src/utils/today.util';

// In Twenty a membership usually exists before its type is chosen. Without
// this it would get no end date and never expire.
const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<Record<string, unknown>>>) =>
  retrying(() => fillMembership(restRecords(), event.recordId, today()));

export default defineLogicFunction({
  universalIdentifier: 'b0b1f6a2-6d0e-4c3f-9a57-2f6f0c8f5d13',
  name: 'on-membership-type-changed',
  description: 'Fills the end and amount of a membership once its type is chosen',
  timeoutSeconds: 20,
  handler,
  databaseEventTriggerSettings: { eventName: 'membership.updated', updatedFields: ['membershipTypeId'] },
});
