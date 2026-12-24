import { type AppConfig } from 'src/types/app-config';
import { type ConsentAction } from 'src/types/consent-action';
import { type Memo } from 'src/types/memo';
import { type RecordStore, type StoredRecord } from 'src/types/record-store';
import { compareChanges } from 'src/utils/change-time.util';
import { deriveStatus } from 'src/utils/derive-status.util';
import { handleStatusEdit } from 'src/utils/handle-status-edit.util';
import { isTransientError } from 'src/utils/is-transient-error.util';
import { joinWaitingLists } from 'src/utils/list-consent.util';
import { reconcileConsent } from 'src/utils/reconcile-consent.util';
import { toConsentRecord } from 'src/utils/to-consent-record.util';

const PAGE_SIZE = 60;
// Newer records may still be handled by the function that reacts to them.
const SETTLED_AFTER_MS = 5 * 60_000;

// The records to look at, by the date that moves when there is news. The key
// holds how far the app got.
const SOURCES = [
  { name: 'consents', key: 'catch-up:consents', field: 'updatedAt', consentIdOf: (record: StoredRecord) => record.id },
  {
    name: 'consentChanges',
    key: 'catch-up:consentChanges:updatedAt',
    field: 'updatedAt',
    consentIdOf: (record: StoredRecord) => String(record.consentId ?? ''),
  },
] as const;

type Options = { stopAt: number; clock?: () => number };

// Brings one consent and its history in line. The status alone does not tell
// which of the two is behind. A withdrawal in the history always stands, and one
// on the consent stands unless a change was added after it: nobody who withdrew
// may count as granted because a function did not run.
const bringInLine = async (
  store: RecordStore,
  config: AppConfig,
  record: StoredRecord,
  history: StoredRecord[],
  now: number,
): Promise<boolean> => {
  const { id, status } = toConsentRecord(record);
  const actions = [...history].sort(compareChanges).map((change) => change.action as ConsentAction);
  const derived = deriveStatus(actions);
  // A new request after a withdrawal is not a grant.
  const isWithdrawnLast = actions.filter((action) => action !== 'REQUESTED').pop() === 'WITHDRAWN';

  if (status === derived) {
    return false;
  }

  const latestChangeAt = history.map((change) => String(change.createdAt ?? '')).sort().pop() ?? '';
  const isWithdrawnByHand = status === 'WITHDRAWN' && latestChangeAt <= String(record.updatedAt ?? '');

  if (isWithdrawnByHand || (status === 'GRANTED' && !isWithdrawnLast)) {
    await handleStatusEdit(store, config, id, now);
  } else {
    await reconcileConsent(store, config, id, now);
  }

  return true;
};

// The functions that react to a change can fail when many records change at
// once, and Twenty only tries them again for a few seconds. Every hour this
// goes over the consents and changes that are new since the last time, in the
// order they changed, and stops when the time is up. Returns how many
// consents it corrected.
export const catchUpConsents = async (
  store: RecordStore,
  memo: Memo,
  config: AppConfig,
  now: number,
  { stopAt, clock = Date.now }: Options,
): Promise<number> => {
  const until = new Date(now - SETTLED_AFTER_MS).toISOString();
  let corrected = 0;

  for (const { name, key, field, consentIdOf } of SOURCES) {
    let after = await memo.get<string>(key);

    while (clock() < stopAt) {
      const { records, endCursor } = await store.page(name, { orderBy: field, until, after, limit: PAGE_SIZE });

      if (records.length === 0) {
        break;
      }

      const ids = [...new Set(records.map(consentIdOf))].filter((id) => id !== '');
      const [consents, changes] = await Promise.all([
        store.find('consents', { id: ids }),
        store.find('consentChanges', { consentId: ids }),
      ]);

      for (const consent of consents) {
        const history = changes.filter(({ consentId }) => consentId === consent.id);

        try {
          corrected += (await bringInLine(store, config, consent, history, now)) ? 1 : 0;
        } catch (error) {
          if (isTransientError(error)) {
            throw error;
          }

          // One consent Twenty refuses must not keep the others waiting.
          console.error(`Consent ${consent.id} could not be corrected`, error instanceof Error ? error.message : error);
        }
      }

      await joinWaitingLists(store, memo, consents, now);

      if (!endCursor) {
        break;
      }

      after = endCursor;
      await memo.set(key, after);
    }
  }

  return corrected;
};
