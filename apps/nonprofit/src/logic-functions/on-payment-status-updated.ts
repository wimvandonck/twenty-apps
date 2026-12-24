import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordUpdateEvent } from 'twenty-sdk/define';

import { restRecords } from 'src/twenty-client/rest-records';
import { applyPaymentStatus } from 'src/utils/apply-payment-status.util';
import { retrying } from 'src/utils/retrying.util';

// A payment's status flows to what it pays for: registrations keep a copy,
// memberships become active and orders paid. The event only says that the
// status changed; the status itself is read from the payment.
const handler = async (event: DatabaseEventPayload<ObjectRecordUpdateEvent<{ status?: string | null }>>) => {
  const status = event.properties.after?.status;

  if (!status || status === event.properties.before?.status) {
    return { updated: 0 };
  }

  return retrying(() => applyPaymentStatus(restRecords(), event.recordId));
};

export default defineLogicFunction({
  universalIdentifier: 'af8acd6e-bb74-4c55-a30b-0ad668a9d4dc',
  name: 'on-payment-status-updated',
  description: 'Passes a payment status on to its registrations, memberships and orders',
  timeoutSeconds: 60,
  handler,
  databaseEventTriggerSettings: { eventName: 'payment.updated', updatedFields: ['status'] },
});
