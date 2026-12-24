import { type RecordStore, type StoredRecord } from 'src/types/record-store';
import { compareChanges } from 'src/utils/change-time.util';

const DECIDING_ACTIONS = ['CONFIRMED', 'GRANTED', 'WITHDRAWN'];
const UNDATED_LIMIT = 200;
// More than one, since a date in the future puts a change first that counts earlier.
const DATED_LIMIT = 10;

// Changes added by hand without a date. Ordering by date puts them last, so
// they are read apart.
export const fetchUndatedChanges = (store: RecordStore, consentId: string): Promise<StoredRecord[]> =>
  store.find('consentChanges', { consentId, occurredAt: null }, { orderBy: { field: 'createdAt', direction: 'desc' }, limit: UNDATED_LIMIT });

// The latest confirmation, grant or withdrawal of a consent: the change that
// decides its status, whatever number of requests came after it.
export const fetchLatestDecidingChange = async (
  store: RecordStore,
  consentId: string,
  undated?: StoredRecord[],
): Promise<StoredRecord | null> => {
  const [dated, withoutDate] = await Promise.all([
    Promise.all(
      DECIDING_ACTIONS.map((action) =>
        store.find('consentChanges', { consentId, action }, { orderBy: { field: 'occurredAt', direction: 'desc' }, limit: DATED_LIMIT }),
      ),
    ),
    undated ?? fetchUndatedChanges(store, consentId),
  ]);
  const candidates = [...dated.flat(), ...withoutDate.filter((change) => DECIDING_ACTIONS.includes(String(change.action)))];

  return candidates.sort(compareChanges).pop() ?? null;
};
