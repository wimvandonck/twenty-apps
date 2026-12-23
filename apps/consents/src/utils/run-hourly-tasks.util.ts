import { BACKFILL_LINKS_PER_RUN } from 'src/constants/hourly-run';
import { fetchPendingConsents } from 'src/twenty-client/fetch-pending-consents';
import { type AppConfig } from 'src/types/app-config';
import { type RecordStore } from 'src/types/record-store';
import { backfillPreferenceLinks } from 'src/utils/backfill-preference-links.util';
import { groupPendingForRetry } from 'src/utils/group-pending-for-retry.util';
import { sendConfirmation } from 'src/utils/send-confirmation.util';

// Sends the confirmation mails that could not go out before, then gives some
// of the people still without a preferences link one. The mails come first:
// someone is waiting for them, and the links must not use up the run's time.
export const runHourlyTasks = async (
  store: RecordStore,
  config: AppConfig,
  now: number,
): Promise<{ linked: number; retried: number; sent: number }> => {
  let retried = 0;
  let sent = 0;

  if (config.brevoApiKey) {
    const groups = groupPendingForRetry(await fetchPendingConsents(store), now);

    retried = groups.length;

    for (const group of groups) {
      const result = await sendConfirmation(store, config, group, now);

      if (result.sent) {
        sent += 1;
      } else if (result.retry) {
        break;
      }
    }
  }

  return { linked: await backfillPreferenceLinks(store, config, BACKFILL_LINKS_PER_RUN), retried, sent };
};
