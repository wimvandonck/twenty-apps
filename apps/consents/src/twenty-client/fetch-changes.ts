import { fetchLatestDecidingChange, fetchUndatedChanges } from 'src/twenty-client/fetch-latest-deciding-change';
import { type ConsentAction } from 'src/types/consent-action';
import { type RecordStore } from 'src/types/record-store';
import { changeTime, compareChanges } from 'src/utils/change-time.util';

export type ChangeSummary = {
  id: string;
  action: ConsentAction;
  submissionId: string | null;
  language: string | null;
  createdAt: string | null;
  // When the change counts: its date, or when it was created.
  at: string;
};

const HISTORY_LIMIT = 200;

// The changes of a consent that decide its status, oldest first: the newest
// ones, and always the latest grant, confirmation or withdrawal. That one
// decides the status on its own, so requests piling up after it (anyone can
// repeat a public form) never push it out of sight.
export const fetchChanges = async (store: RecordStore, consentId: string): Promise<ChangeSummary[]> => {
  const [newest, undated] = await Promise.all([
    store.find('consentChanges', { consentId }, { orderBy: { field: 'occurredAt', direction: 'desc' }, limit: HISTORY_LIMIT }),
    fetchUndatedChanges(store, consentId),
  ]);
  const changes = new Map([...[...newest].reverse(), ...undated].map((change) => [change.id, change]));

  if (newest.length === HISTORY_LIMIT && newest.every((change) => change.action === 'REQUESTED')) {
    const deciding = await fetchLatestDecidingChange(store, consentId, undated);

    if (deciding) {
      changes.set(deciding.id, deciding);
    }
  }

  return [...changes.values()].sort(compareChanges).map((change) => ({
    id: change.id,
    action: change.action as ConsentAction,
    submissionId: typeof change.submissionId === 'string' && change.submissionId !== '' ? change.submissionId : null,
    language: typeof change.language === 'string' && change.language !== '' ? change.language : null,
    createdAt: typeof change.createdAt === 'string' ? change.createdAt : null,
    at: changeTime(change),
  }));
};
