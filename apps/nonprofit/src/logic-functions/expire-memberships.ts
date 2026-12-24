import { defineLogicFunction } from 'twenty-sdk/define';

import { restRecords } from 'src/twenty-client/rest-records';
import { today } from 'src/utils/today.util';
import { updateInChunks } from 'src/utils/update-in-chunks.util';

// Every night, active memberships whose end date has passed expire.
const handler = async () => {
  const records = restRecords();
  const expired = await records.list('memberships', `and(status[eq]:ACTIVE,endsOn[lt]:"${today()}")`);

  const result = await updateInChunks(expired, (membership) => records.update('memberships', membership.id, { status: 'EXPIRED' }));

  return { expired: result.updated, failed: result.failed };
};

export default defineLogicFunction({
  universalIdentifier: 'e4c10369-db81-427a-8b6a-e0637e6fc871',
  name: 'expire-memberships',
  description: 'Marks active memberships whose end date has passed as expired',
  timeoutSeconds: 120,
  handler,
  cronTriggerSettings: { pattern: '17 2 * * *' },
});
