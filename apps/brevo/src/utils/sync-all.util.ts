import { type BrevoDeps, type TwentyDeps } from 'src/types/brevo-deps';
import { BrevoError } from 'src/utils/brevo-error.util';
import { ensureBrevoList } from 'src/utils/ensure-brevo-list.util';
import { isRateLimited } from 'src/utils/is-transient-error.util';
import { planNightlySync } from 'src/utils/plan-nightly-sync.util';
import { releaseAddress } from 'src/utils/release-address.util';
import { stopSyncWithoutEmailType } from 'src/utils/stop-sync-without-email-type.util';
import { syncPerson } from 'src/utils/sync-person.util';

// The function may run for 900 seconds; no person is started after this.
export const BUDGET_MS = 780_000;
const DEFAULT_WAIT_SECONDS = 30;
// Brevo's hourly limit is not worth waiting for: the rest is for the next night.
const MAX_WAIT_SECONDS = 120;
const MAX_ATTEMPTS = 4;

const waitSeconds = (error: unknown) =>
  (error instanceof BrevoError ? error.retryAfterSeconds : null) ?? DEFAULT_WAIT_SECONDS;

// Errors of both services can hold the person's name, address or consents,
// which don't belong in a log.
const describe = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;

  return typeof status === 'number' ? `status ${status}` : error instanceof Error ? error.name : 'unknown error';
};

// Compares every contact in Brevo with Twenty and corrects the differences,
// to catch up on anything a trigger missed: people to add, consents to write,
// and people who left, withdrew, changed address or were deleted. Each person
// is read again before writing. Safe to repeat; a list or a person that fails
// is counted and skipped.
export const syncAll = async (
  twenty: TwentyDeps,
  brevo: BrevoDeps,
  {
    clock = Date.now,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    budgetMs = BUDGET_MS,
    random = Math.random,
  }: { clock?: () => number; sleep?: (ms: number) => Promise<void>; budgetMs?: number; random?: () => number } = {},
) => {
  const startedAt = clock();

  await stopSyncWithoutEmailType(twenty);

  const contacts = await brevo.getContacts();
  const listIdsByPerson = new Map<string, string[]>();
  let failedLists = 0;

  for (const list of await twenty.getLists()) {
    if (!list.isSynced) {
      continue;
    }

    try {
      const isGone = list.brevoListId !== null && !(await brevo.hasList(list.brevoListId));

      if (isGone) {
        await twenty.setBrevoListId(list.id, null);
      }

      await ensureBrevoList(twenty, brevo, isGone ? { ...list, brevoListId: null } : list, { reusesEmptyList: true });

      for (const personId of await twenty.getMemberPersonIds(list.id)) {
        listIdsByPerson.set(personId, [...(listIdsByPerson.get(personId) ?? []), list.id]);
      }
    } catch (error) {
      failedLists += 1;
      console.error(`Brevo sync failed for list ${list.id}:`, describe(error));
    }
  }

  const lists = await twenty.getLists();
  const steps = planNightlySync({
    contacts,
    lists,
    people: await twenty.getPeople(),
    consentsByPerson: await twenty.getConsentsByPerson(),
    listIdsByPerson,
    emailTypeNames: await twenty.getEmailTypeNames(),
    startAt: random(),
  });
  const result = { lists: lists.filter(({ isSynced }) => isSynced).length, updated: 0, failed: 0, failedLists, postponed: 0 };

  for (const [index, step] of steps.entries()) {
    for (let attempt = 1; ; attempt += 1) {
      if (clock() - startedAt >= budgetMs) {
        return { ...result, postponed: steps.length - index };
      }

      try {
        await (step.kind === 'person'
          ? syncPerson(twenty, brevo, step.personId)
          : releaseAddress(twenty, brevo, step.email));
        result.updated += 1;
        break;
      } catch (error) {
        if (isRateLimited(error)) {
          if (waitSeconds(error) > MAX_WAIT_SECONDS) {
            return { ...result, postponed: steps.length - index };
          }

          if (attempt < MAX_ATTEMPTS) {
            await sleep(waitSeconds(error) * 1000);
            continue;
          }
        }

        result.failed += 1;
        console.error(`Brevo sync failed for ${step.kind === 'person' ? `person ${step.personId}` : 'a former address'}:`, describe(error));
        break;
      }
    }
  }

  return result;
};
