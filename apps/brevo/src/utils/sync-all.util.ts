import { type BrevoDeps, type TwentyDeps } from 'src/types/brevo-deps';
import { ensureBrevoList } from 'src/utils/ensure-brevo-list.util';
import { syncPerson } from 'src/utils/sync-person.util';

// Brevo's rate limit: the rest waits for the next run.
const isRateLimited = (error: unknown) => error instanceof Error && error.message.includes('(429)');

// Puts every member of every synced list in Brevo, with their consents.
// Safe to repeat; catches up on anything a trigger missed. Someone on
// several lists is written once, with all of them. A list that cannot be
// prepared, a person Twenty cannot give and a contact Brevo refuses are
// counted and skipped.
export const syncAll = async (twenty: TwentyDeps, brevo: BrevoDeps) => {
  let contacts = 0;
  let failed = 0;
  let failedLists = 0;
  const lists = await twenty.getSyncedLists();
  const brevoListIdsByPerson = new Map<string, number[]>();
  const result = () => ({ lists: lists.length, contacts, failed, failedLists });

  for (const list of lists) {
    try {
      const brevoListId = await ensureBrevoList(twenty, brevo, list);

      for (const personId of await twenty.getMemberPersonIds(list.id)) {
        brevoListIdsByPerson.set(personId, [...(brevoListIdsByPerson.get(personId) ?? []), brevoListId]);
      }
    } catch (error) {
      failedLists += 1;
      console.error(`Brevo sync failed for list ${list.id}`, error);

      if (isRateLimited(error)) {
        return result();
      }
    }
  }

  for (const [personId, brevoListIds] of brevoListIdsByPerson) {
    try {
      const { synced } = await syncPerson(twenty, brevo, personId, brevoListIds);

      contacts += synced ? 1 : 0;
    } catch (error) {
      failed += 1;
      console.error(`Brevo sync failed for person ${personId}`, error);

      if (isRateLimited(error)) {
        return result();
      }
    }
  }

  return result();
};
