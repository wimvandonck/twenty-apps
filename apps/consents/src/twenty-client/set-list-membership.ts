import { type RecordStore } from 'src/types/record-store';
import { isAddedAlready, isRemovedAlready } from 'src/utils/is-already-done.util';

const unless = (isDone: (error: unknown) => boolean) => (error: unknown) => {
  if (!isDone(error)) {
    throw error;
  }
};

export const removeMember = async (store: RecordStore, memberId: string): Promise<void> => {
  await store.remove('messageListMembers', memberId).catch(unless(isRemovedAlready));
};

// Makes the person a member of the list, or not. Safe to repeat.
export const setListMembership = async (
  store: RecordStore,
  listId: string,
  personId: string,
  isMember: boolean,
): Promise<void> => {
  const members = await store.find('messageListMembers', { listId, personId });

  if (isMember && members.length === 0) {
    await store.create('messageListMembers', { listId, personId }).then(() => undefined, unless(isAddedAlready));
  }

  if (!isMember) {
    for (const member of members) {
      await removeMember(store, member.id);
    }
  }
};
