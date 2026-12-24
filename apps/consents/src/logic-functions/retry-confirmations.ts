import { defineLogicFunction } from 'twenty-sdk/define';

import { createRecordStore } from 'src/twenty-client/create-record-store';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { runHourlyTasks } from 'src/utils/run-hourly-tasks.util';

// Sends confirmation mails that could not go out before, for example because
// Brevo's daily limit was reached. Also gives people still without a
// preferences link one, such as those who existed before the secret was set.
const handler = async () => {
  const config = readAppConfigOrNull();

  if (!config) {
    return { linked: 0, retried: 0, sent: 0 };
  }

  return runHourlyTasks(createRecordStore(), config, Date.now());
};

export default defineLogicFunction({
  universalIdentifier: '8afa6fdf-f3fe-4879-9210-8301f1d100e9',
  name: 'retry-confirmations',
  description: 'Sends confirmation mails that could not be sent earlier and fills in missing preference links',
  timeoutSeconds: 120,
  handler,
  cronTriggerSettings: { pattern: '7 * * * *' },
});
