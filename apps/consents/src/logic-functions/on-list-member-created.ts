import { defineLogicFunction, type DatabaseEventPayload, type ObjectRecordCreateEvent } from 'twenty-sdk/define';
import { kv } from 'twenty-sdk/logic-function';

import { createRecordStore } from 'src/twenty-client/create-record-store';
import { settleNewMember } from 'src/utils/list-consent.util';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { retrying } from 'src/utils/retrying.util';

type Member = { listId?: string | null; personId?: string | null };

// Someone who joins a list that requires consent, through a form, a segment or
// by hand, stays on it only with that consent.
const handler = async (event: DatabaseEventPayload<ObjectRecordCreateEvent<Member>>) => {
  const { listId, personId } = event.properties.after ?? {};

  if (!listId || !personId || !readAppConfigOrNull()) {
    return { checked: false };
  }

  return { checked: true, member: await retrying(() => settleNewMember(createRecordStore(), kv, { listId, personId }, Date.now())) };
};

export default defineLogicFunction({
  universalIdentifier: '704b2f07-b697-4955-a578-eb2debd8e26c',
  name: 'on-list-member-created',
  description: 'Takes someone without consent off a list that requires it, until they consent',
  timeoutSeconds: 30,
  handler,
  databaseEventTriggerSettings: { eventName: 'messageListMember.created' },
});
