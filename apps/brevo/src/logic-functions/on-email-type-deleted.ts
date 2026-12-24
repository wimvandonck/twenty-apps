import { defineLogicFunction } from 'twenty-sdk/define';

import { stopSyncWithoutEmailType } from 'src/utils/stop-sync-without-email-type.util';
import { withBrevo } from 'src/utils/with-brevo.util';

export default defineLogicFunction({
  universalIdentifier: '8eccb74c-ad3b-4498-b956-1381f0221e13',
  name: 'on-email-type-deleted',
  description: 'Stops the Brevo sync of lists whose required email type was deleted',
  timeoutSeconds: 30,
  handler: async () => withBrevo(stopSyncWithoutEmailType),
  databaseEventTriggerSettings: { eventName: 'emailType.deleted' },
});
