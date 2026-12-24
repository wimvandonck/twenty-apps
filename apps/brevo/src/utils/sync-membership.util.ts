import { type BrevoDeps, type TwentyDeps } from 'src/types/brevo-deps';
import { syncPerson } from 'src/utils/sync-person.util';

// Follows one membership in Brevo: joining a synced list adds the contact to
// its Brevo list, leaving takes it off.
export const syncMembership = async (twenty: TwentyDeps, brevo: BrevoDeps, listId: string, personId: string) => {
  const list = (await twenty.getLists()).find(({ id }) => id === listId);

  // A list that never had a Brevo list has nothing to follow.
  if (!list || (!list.isSynced && list.brevoListId === null)) {
    return { synced: false };
  }

  return syncPerson(twenty, brevo, personId);
};
