import { type BrevoContact, type SyncedList } from 'src/types/brevo-deps';
import { consentAttributeName } from 'src/utils/consent-attribute-name.util';

// What a Brevo contact has and should not have: lists kept by this app, and
// consents that are true in Brevo without a granted consent in Twenty.
export const surplusInBrevo = (
  contact: BrevoContact | null,
  wanted: { attributes: Record<string, boolean>; brevoListIds: number[] },
  lists: SyncedList[],
  emailTypeNames: string[],
) => {
  const keptByApp = new Set(lists.flatMap(({ brevoListId }) => (brevoListId === null ? [] : [brevoListId])));
  const attributes = new Set([...Object.keys(wanted.attributes), ...emailTypeNames.map(consentAttributeName)]);

  return {
    brevoListIds: (contact?.listIds ?? []).filter((id) => keptByApp.has(id) && !wanted.brevoListIds.includes(id)),
    attributes: [...attributes].filter(
      (name) => contact?.attributes[name] === true && wanted.attributes[name] !== true,
    ),
  };
};
