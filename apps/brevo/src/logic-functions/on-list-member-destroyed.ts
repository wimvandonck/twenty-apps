import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordDestroyEvent } from 'twenty-sdk/define';

import { syncMembership } from 'src/utils/sync-membership.util';
import { withBrevo } from 'src/utils/with-brevo.util';

type Member = { listId?: string | null; personId?: string | null };

// A membership removed for good, without being deleted first, also leaves the Brevo list.
const handler = async (event: DatabaseEventPayload<ObjectRecordDestroyEvent<Member>>) => {
  const { listId, personId } = event.properties.before ?? {};

  return listId && personId
    ? withBrevo((twenty, brevo) => syncMembership(twenty, brevo, listId, personId))
    : { synced: false };
};

export default defineLogicFunction({
  universalIdentifier: '6558945b-7e29-48ce-b6db-dadc6249cd2c',
  name: 'on-list-member-destroyed',
  description: 'Takes someone whose membership was destroyed off the Brevo list',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'messageListMember.destroyed' },
});
