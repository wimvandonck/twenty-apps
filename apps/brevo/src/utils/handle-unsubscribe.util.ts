import { type TwentyDeps } from 'src/types/brevo-deps';

type Unsubscribe = { email: string; listIds: number[] };

// Runs every step, also after one fails, then reports the first failure.
const attemptAll = async (steps: Array<() => Promise<unknown>>) => {
  const errors: unknown[] = [];

  for (const step of steps) {
    await step().catch((error: unknown) => errors.push(error));
  }

  if (errors.length > 0) {
    throw errors[0];
  }
};

// An unsubscribe in Brevo withdraws the person's consents in Twenty (with
// Brevo as source) and takes the person off the lists the mail was sent to.
// Leaving the lists does not wait for the consents: when one fails the other
// still happens, and the failure is reported so Brevo sends the event again.
export const handleUnsubscribe = async (twenty: TwentyDeps, unsubscribe: Unsubscribe) => {
  const people = await twenty.findPersonIdsByEmail(unsubscribe.email);

  // Several people can share an address. An unsubscribe must never withdraw
  // someone else's consents, so then nothing changes.
  if (people.length !== 1) {
    return { handled: false };
  }

  const [personId] = people;

  await attemptAll([
    () => twenty.withdrawAllConsents(personId),
    async () => {
      const lists = unsubscribe.listIds.length > 0 ? await twenty.getListsByBrevoIds(unsubscribe.listIds) : [];

      await attemptAll(lists.map((list) => () => twenty.removeMembership(list.id, personId)));
    },
  ]);

  return { handled: true };
};

// Every unsubscribe of one webhook call.
export const handleUnsubscribes = async (twenty: TwentyDeps, unsubscribes: Unsubscribe[]) => {
  let handled = false;

  await attemptAll(
    unsubscribes.map((unsubscribe) => async () => {
      handled = (await handleUnsubscribe(twenty, unsubscribe)).handled || handled;
    }),
  );

  return { handled };
};
