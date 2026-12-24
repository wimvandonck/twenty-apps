import { type PersonConsent, type SyncedList } from 'src/types/brevo-deps';
import { consentAttributeName } from 'src/utils/consent-attribute-name.util';

type WantedInput = {
  consents: PersonConsent[];
  memberListIds: string[];
  lists: SyncedList[];
};

// What Brevo should hold for a person: a true or false attribute per consent
// and the synced lists they are on. A list that requires an email type only
// counts with a granted consent for it.
export const wantedContact = ({ consents, memberListIds, lists }: WantedInput) => {
  const attributes: Record<string, boolean> = {};

  // Two email types can share an attribute; one refusal is enough then.
  for (const { emailTypeName, isGranted } of consents) {
    const attribute = consentAttributeName(emailTypeName);

    attributes[attribute] = isGranted && attributes[attribute] !== false;
  }

  const granted = new Set(consents.filter(({ isGranted }) => isGranted).map(({ emailTypeId }) => emailTypeId));

  return {
    attributes,
    lists: lists.filter(
      (list) =>
        list.isSynced &&
        memberListIds.includes(list.id) &&
        (list.requiredEmailTypeId === null || granted.has(list.requiredEmailTypeId)),
    ),
  };
};
