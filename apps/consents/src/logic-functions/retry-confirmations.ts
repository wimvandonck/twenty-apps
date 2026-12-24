import { defineLogicFunction } from 'twenty-sdk/define';
import { kv } from 'twenty-sdk/logic-function';

import { HOURLY_RUN_BUDGET_MS } from 'src/constants/hourly-run';
import { createPatientStore } from 'src/twenty-client/create-patient-store';
import { createRecordStore } from 'src/twenty-client/create-record-store';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { runHourlyTasks } from 'src/utils/run-hourly-tasks.util';

// Sends confirmation mails that could not go out before, for example because
// Brevo's daily limit was reached. Also gives people still without a
// preferences link one, such as those who existed before the secret was set,
// corrects consents whose change was missed, such as a large bulk edit, and
// takes people without consent off the lists that require it.
const handler = async () => {
  const config = readAppConfigOrNull();

  if (!config) {
    return { corrected: 0, left: 0, linked: 0, retried: 0, sent: 0, failed: [] };
  }

  const now = Date.now();
  const stopAt = now + HOURLY_RUN_BUDGET_MS;

  return runHourlyTasks(createPatientStore(createRecordStore(), { stopWaitingAt: stopAt }), kv, config, now, { stopAt });
};

export default defineLogicFunction({
  universalIdentifier: '8afa6fdf-f3fe-4879-9210-8301f1d100e9',
  name: 'retry-confirmations',
  description: 'Sends confirmation mails that could not be sent earlier and corrects consents and preference links that are behind',
  timeoutSeconds: 600,
  handler,
  cronTriggerSettings: { pattern: '7 * * * *' },
});
