import { defineLogicFunction } from 'twenty-sdk/define';

import { restRecords } from 'src/twenty-client/rest-records';
import { catchUp } from 'src/utils/catch-up.util';
import { today } from 'src/utils/today.util';
import { updateInChunks } from 'src/utils/update-in-chunks.util';

// The function may run for 300 seconds. After this a request refused by
// Twenty's rate limit is not repeated.
const WAIT_MS = 270_000;

// Every night, the records that the last days' changes left behind are
// finished. Then active memberships whose end date has passed expire; what
// does not fit in one night follows in the next.
const handler = async () => {
  const records = restRecords(undefined, { stopWaitingAt: Date.now() + WAIT_MS });
  const caughtUp = await catchUp(records, new Date()).catch((error: unknown) => {
    console.error('Catching up failed', error);

    return { failed: 1 };
  });

  const expired = await records.list('memberships', `and(status[eq]:ACTIVE,endsOn[lt]:"${today()}")`);

  const result = await updateInChunks(expired, (membership) => records.update('memberships', membership.id, { status: 'EXPIRED' }));

  return { expired: result.updated, failed: result.failed + caughtUp.failed };
};

export default defineLogicFunction({
  universalIdentifier: 'e4c10369-db81-427a-8b6a-e0637e6fc871',
  name: 'expire-memberships',
  description: 'Marks active memberships whose end date has passed as expired',
  timeoutSeconds: 300,
  handler,
  cronTriggerSettings: { pattern: '17 2 * * *' },
});
