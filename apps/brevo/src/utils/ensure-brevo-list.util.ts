import { type BrevoDeps, type SyncedList, type TwentyDeps } from 'src/types/brevo-deps';

// The Brevo list of a Twenty list, created the first time it is needed.
// Members added at once each start a run that may create one, and creating
// takes a moment. So a run looks again before it saves its own and after, and
// gives way to the Brevo list another run saved.
export const ensureBrevoList = async (twenty: TwentyDeps, brevo: BrevoDeps, list: SyncedList): Promise<number> => {
  if (list.brevoListId !== null) {
    return list.brevoListId;
  }

  const readSaved = async () => (await twenty.getList(list.id))?.brevoListId ?? null;
  const name = list.name || 'Twenty list';
  const others = (await twenty.getLists()).filter(({ id }) => id !== list.id);
  // Two lists of one name must not end up sharing a Brevo list.
  const isOnlyOne = others.every((other) => (other.name || 'Twenty list') !== name);
  const brevoListId = await brevo.createList(name, isOnlyOne ? others.flatMap((other) => other.brevoListId ?? []) : undefined);
  let saved = await readSaved();

  if (saved === null) {
    await twenty.setBrevoListId(list.id, brevoListId);
    saved = await readSaved();
  }

  if (saved !== null && saved !== brevoListId) {
    await brevo.deleteList(brevoListId).catch(() => undefined);

    return saved;
  }

  return brevoListId;
};
