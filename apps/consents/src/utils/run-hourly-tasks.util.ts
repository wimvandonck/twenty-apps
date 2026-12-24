import { BACKFILL_LINKS_PER_RUN, REST_CONCURRENCY } from 'src/constants/hourly-run';
import { completePendingConsents, fetchUnsentConsents } from 'src/twenty-client/fetch-pending-consents';
import { type AppConfig } from 'src/types/app-config';
import { type Memo } from 'src/types/memo';
import { type RecordStore } from 'src/types/record-store';
import { backfillPreferenceLinks } from 'src/utils/backfill-preference-links.util';
import { catchUpConsents } from 'src/utils/catch-up-consents.util';
import { groupPendingForRetry } from 'src/utils/group-pending-for-retry.util';
import { settleAllLists } from 'src/utils/list-consent.util';
import { relinkPreferences } from 'src/utils/relink-preferences.util';
import { sendConfirmation } from 'src/utils/send-confirmation.util';

type Options = { stopAt: number; clock?: () => number };

// Sends the confirmation mails that could not go out before, a few at a time:
// reading everything first could use up the run without sending any.
const sendWaitingMails = async (store: RecordStore, config: AppConfig, now: number, { stopAt, clock = Date.now }: Options) => {
  const consents = config.brevoApiKey ? await fetchUnsentConsents(store) : [];
  const handled = new Set<string>();
  let sent = 0;

  for (let start = 0; start < consents.length && clock() < stopAt; start += REST_CONCURRENCY) {
    const pending = await completePendingConsents(store, consents.slice(start, start + REST_CONCURRENCY));

    for (const group of groupPendingForRetry(pending, now)) {
      // One mail covers a whole submission, also when its consents are spread.
      if (handled.has(group.submissionId)) {
        continue;
      }

      handled.add(group.submissionId);

      const result = await sendConfirmation(store, config, group, now);

      if (result.sent) {
        sent += 1;
      } else if (result.retry) {
        return { retried: handled.size, sent };
      }
    }
  }

  return { retried: handled.size, sent };
};

// Corrects consents a function missed, sends the waiting confirmation mails,
// takes people without consent off the lists that require it, then sees to the
// preferences links. Withdrawals and mails come first, and
// one part that fails does not hold back the next.
export const runHourlyTasks = async (
  store: RecordStore,
  memo: Memo,
  config: AppConfig,
  now: number,
  options: Options,
): Promise<{ corrected: number; left: number; linked: number; retried: number; sent: number; failed: string[] }> => {
  const failed: string[] = [];
  const part = async <T>(name: string, run: () => Promise<T>, otherwise: T): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      console.error(`Hourly run of Consents: ${name} stopped early`, error instanceof Error ? error.message : error);
      failed.push(name);

      return otherwise;
    }
  };
  // Half the time at most for the corrections, so a large import does not
  // keep the mails waiting for hours.
  const halfway = now + (options.stopAt - now) / 2;
  const corrected = await part('correcting consents', () => catchUpConsents(store, memo, config, now, { ...options, stopAt: halfway }), 0);
  // While consents are still behind, as after a large import, who is without
  // consent is not known yet, so nobody is taken off a list.
  const isCaughtUp = !failed.includes('correcting consents') && (options.clock ?? Date.now)() < halfway;
  const mails = await part('sending mails', () => sendWaitingMails(store, config, now, options), { retried: 0, sent: 0 });
  const left = isCaughtUp ? await part('taking people off lists', () => settleAllLists(store, memo, now, options), 0) : 0;
  const added = await part('adding links', () => backfillPreferenceLinks(store, config, BACKFILL_LINKS_PER_RUN), 0);
  const renewed = await part(
    'renewing links',
    () => relinkPreferences(store, memo, config, now, { ...options, max: BACKFILL_LINKS_PER_RUN - added }),
    0,
  );

  return { corrected, left, linked: added + renewed, ...mails, failed };
};
