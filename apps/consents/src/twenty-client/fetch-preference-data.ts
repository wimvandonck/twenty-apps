import { type ConsentStatus } from 'src/types/consent-status';
import { type PreferenceData } from 'src/types/preference-data';
import { type RecordStore } from 'src/types/record-store';
import { combineStatuses } from 'src/utils/combine-statuses.util';
import { personName } from 'src/utils/person-name.util';

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// What the preferences page shows for a person, or null when the person is gone.
export const fetchPreferenceData = async (store: RecordStore, personId: string): Promise<PreferenceData | null> => {
  const person = await store.findOne('people', personId);

  if (!person) {
    return null;
  }

  const [emailTypes, consents, lists, memberships] = await Promise.all([
    store.find('emailTypes', { isActive: true }, { orderBy: { field: 'name', direction: 'asc' }, limit: 200 }),
    store.find('consents', { personId }, { limit: 200 }),
    store.find('messageLists', { showOnPreferencePage: true }, { orderBy: { field: 'name', direction: 'asc' }, limit: 200 }),
    store.find('messageListMembers', { personId }, { limit: 500 }),
  ]);
  const statusOf = (emailTypeId: string) =>
    combineStatuses(consents.filter((consent) => consent.emailTypeId === emailTypeId).map(({ status }) => status as ConsentStatus | null));
  // Who gave consent for a type that is no longer active can still take it back.
  const activeIds = new Set(emailTypes.map(({ id }) => id));
  const inactiveIds = [...new Set(consents.map(({ emailTypeId }) => String(emailTypeId ?? '')))].filter(
    (id) => id !== '' && !activeIds.has(id) && statusOf(id) === 'GRANTED',
  );
  const inactiveTypes = inactiveIds.length > 0 ? await store.find('emailTypes', { id: inactiveIds }) : [];
  const memberOf = new Set(memberships.map((member) => member.listId));

  return {
    firstName: personName(person).firstName,
    emailTypes: [...emailTypes, ...inactiveTypes].map((type) => ({
      id: type.id,
      name: text(type.name),
      description: text(type.description),
      status: statusOf(type.id),
    })),
    lists: lists.map((list) => ({
      id: list.id,
      name: text(list.name),
      requiredEmailTypeId: typeof list.requiredEmailTypeId === 'string' && list.requiredEmailTypeId !== '' ? list.requiredEmailTypeId : null,
      isMember: memberOf.has(list.id),
    })),
  };
};
