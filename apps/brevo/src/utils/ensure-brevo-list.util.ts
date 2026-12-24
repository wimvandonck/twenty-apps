import { type BrevoDeps, type SyncedList, type TwentyDeps } from 'src/types/brevo-deps';

const DEFAULT_NAME = 'Twenty list';

const findLeftBehind = async (twenty: TwentyDeps, brevo: BrevoDeps, listId: string, name: string): Promise<number | null> => {
  const others = (await twenty.getLists()).filter(({ id }) => id !== listId);

  // Two lists of one name must not end up sharing a Brevo list.
  return others.some((other) => (other.name || DEFAULT_NAME) === name)
    ? null
    : brevo.findEmptyList(name, others.flatMap((other) => other.brevoListId ?? []));
};

// The Brevo list of a Twenty list, created the first time it is needed.
// Members added at once each start a run that may create one, and creating
// takes a moment. So a run looks again before it saves its own and after, and
// gives way to the Brevo list another run saved.
export const ensureBrevoList = async (
  twenty: TwentyDeps,
  brevo: BrevoDeps,
  list: SyncedList,
  // Takes an empty Brevo list of the same name that a run that was cut off left
  // behind. Only the nightly run does: others may be making that list right now.
  { reusesEmptyList = false }: { reusesEmptyList?: boolean } = {},
): Promise<number> => {
  if (list.brevoListId !== null) {
    return list.brevoListId;
  }

  const readSaved = async () => (await twenty.getList(list.id))?.brevoListId ?? null;
  const name = list.name || DEFAULT_NAME;
  const leftBehind = reusesEmptyList ? await findLeftBehind(twenty, brevo, list.id, name) : null;
  const brevoListId = leftBehind ?? (await brevo.createList(name));
  let saved = await readSaved();

  if (saved === null) {
    await twenty.setBrevoListId(list.id, brevoListId);
    saved = await readSaved();
  }

  if (saved !== null && saved !== brevoListId) {
    if (leftBehind === null) {
      await brevo.deleteList(brevoListId).catch(() => undefined);
    }

    return saved;
  }

  return brevoListId;
};
