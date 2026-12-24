import { type TwentyDeps } from 'src/types/brevo-deps';

// Unticks the sync on lists whose required email type was deleted. Twenty
// empties that field when the deleted email type leaves the trash, and the
// list would then look like one that needs no consent and take everyone.
export const stopSyncWithoutEmailType = async (twenty: TwentyDeps) => {
  const emailTypeIds = await twenty.getEmailTypeIds();
  const stopped = (await twenty.getLists()).filter(
    ({ isSynced, requiredEmailTypeId }) =>
      isSynced && requiredEmailTypeId !== null && !emailTypeIds.includes(requiredEmailTypeId),
  );

  for (const list of stopped) {
    await twenty.stopSync(list.id);
    console.warn(`List ${list.id} no longer syncs with Brevo: its required email type was deleted`);
  }

  return { stopped: stopped.length };
};
