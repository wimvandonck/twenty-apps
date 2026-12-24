import { type PreferenceData } from 'src/types/preference-data';
import { type ShownPreferences } from 'src/types/shown-preferences';
import { buildPreferenceGroups } from 'src/utils/build-preference-groups.util';

export type PostedPreferences = {
  grantedEmailTypeIds: string[];
  memberListIds: string[];
  // What the posted page showed. Without it the page counts as up to date.
  shown?: ShownPreferences;
};

export type PreferenceUpdate = {
  changes: Array<{ emailTypeId: string; action: 'GRANTED' | 'WITHDRAWN' }>;
  memberships: Array<{ listId: string; isMember: boolean }>;
};

// What the person changed on the page. Withdrawing consent also means leaving
// the lists under it.
export const applyPreferences = (data: PreferenceData, posted: PostedPreferences): PreferenceUpdate => {
  const granted = new Set(posted.grantedEmailTypeIds);
  const members = new Set(posted.memberListIds);
  const { shown } = posted;
  const groups = buildPreferenceGroups(data);
  const changes: PreferenceUpdate['changes'] = [];
  const memberships: PreferenceUpdate['memberships'] = [];
  // The person's choice for one item: what they posted when it differs from
  // what the page showed them, otherwise what holds now. An item the page did
  // not show stays as it is, so saving a page that was open for a while does
  // not undo choices made elsewhere since.
  const choice = (isPosted: boolean, wasShown: boolean | undefined, current: boolean): boolean => {
    if (!shown) {
      return isPosted;
    }

    return wasShown !== undefined && isPosted !== wasShown ? isPosted : current;
  };
  const addMembership = (list: { id: string; isMember: boolean }) => {
    const isMember = choice(members.has(list.id), shown?.lists[list.id], list.isMember);

    if (isMember !== list.isMember) {
      memberships.push({ listId: list.id, isMember });
    }
  };

  for (const group of groups.consents) {
    const { id } = group.emailType;
    const wantsConsent = choice(granted.has(id), shown?.emailTypes[id], group.isGranted);

    if (wantsConsent !== group.isGranted) {
      changes.push({ emailTypeId: id, action: wantsConsent ? 'GRANTED' : 'WITHDRAWN' });
    }

    if (group.isGranted && !wantsConsent) {
      memberships.push(...group.lists.filter(({ isMember }) => isMember).map((list) => ({ listId: list.id, isMember: false })));
    }

    // With the box off the lists under it were disabled and posted nothing.
    if (wantsConsent && granted.has(id)) {
      group.lists.forEach(addMembership);
    }
  }

  groups.otherLists.forEach(addMembership);

  return { changes, memberships };
};
