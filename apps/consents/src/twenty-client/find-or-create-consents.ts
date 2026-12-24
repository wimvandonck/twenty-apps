import { fetchPersonConsents } from 'src/twenty-client/fetch-person-consents';
import { type ConsentRecord } from 'src/types/consent-record';
import { type RecordStore } from 'src/types/record-store';
import { personName } from 'src/utils/person-name.util';
import { toConsentRecord } from 'src/utils/to-consent-record.util';

// The consents of a person for an email type, at least one. Twenty has no
// unique key over two fields, so the app looks before it creates and checks
// after.
export const findOrCreateConsents = async (
  store: RecordStore,
  personId: string,
  emailTypeId: string,
): Promise<[ConsentRecord, ...ConsentRecord[]]> => {
  const [first, ...others] = await fetchPersonConsents(store, personId, emailTypeId);

  if (first) {
    return [first, ...others];
  }

  const [person, emailType] = await Promise.all([
    store.findOne('people', personId),
    store.findOne('emailTypes', emailTypeId),
  ]);
  const name = [personName(person).fullName, typeof emailType?.name === 'string' ? emailType.name : '']
    .filter((part) => part !== '')
    .join(' – ');

  const created = await store.create('consents', { personId, emailTypeId, name, status: null });
  // Two requests at the same moment can both create one; the oldest wins.
  const [oldest] = await fetchPersonConsents(store, personId, emailTypeId);

  if (oldest && oldest.id !== created.id) {
    await store.remove('consents', created.id);

    return [oldest];
  }

  return [toConsentRecord(created)];
};
