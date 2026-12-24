import { type ConsentRecord } from 'src/types/consent-record';
import { type RecordStore } from 'src/types/record-store';
import { toConsentRecord } from 'src/utils/to-consent-record.util';

// Every consent of a person for an email type, oldest first. Usually one, but
// merging two people keeps the consents of both.
export const fetchPersonConsents = async (store: RecordStore, personId: string, emailTypeId: string): Promise<ConsentRecord[]> =>
  (
    await store.find(
      'consents',
      { personId, emailTypeId },
      { orderBy: { field: 'createdAt', direction: 'asc' }, limit: 100 },
    )
  ).map(toConsentRecord);
