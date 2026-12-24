import { type RestRecord } from 'src/twenty-client/rest-records';
import { type CurrencyValue } from 'src/types/currency-value';
import { completeMembership } from 'src/utils/complete-membership.util';

type Records = {
  getOrFail: (namePlural: string, id: string) => Promise<RestRecord | null>;
  update: (namePlural: string, id: string, data: Record<string, unknown>) => Promise<void>;
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

// Gives a membership a name, a start, an end and an amount from its type.
// Reads the membership as it is now, so nothing filled in meanwhile is lost,
// and fails when something cannot be read: without its type a membership
// would get no end date and never expire.
export const fillMembership = async (records: Records, membershipId: string, today: string): Promise<{ updated: string[] }> => {
  const membership = await records.getOrFail('memberships', membershipId);

  if (!membership) {
    return { updated: [] };
  }

  const read = (namePlural: string, id: unknown) => (text(id) ? records.getOrFail(namePlural, text(id)) : null);
  const [type, member, company] = await Promise.all([
    read('membershipTypes', membership.membershipTypeId),
    read('people', membership.memberId),
    read('companies', membership.companyId),
  ]);
  const personName = (member?.name ?? {}) as { firstName?: string; lastName?: string };
  const memberName = [personName.firstName, personName.lastName].filter(Boolean).join(' ') || text(company?.name);
  const patch = completeMembership(
    {
      name: text(membership.name),
      startsOn: text(membership.startsOn) || null,
      endsOn: text(membership.endsOn) || null,
      amount: (membership.amount as CurrencyValue) ?? null,
    },
    type ? { name: text(type.name), price: (type.price as CurrencyValue) ?? null, duration: text(type.duration) } : null,
    memberName,
    today,
  );

  if (Object.keys(patch).length > 0) {
    await records.update('memberships', membershipId, patch);
  }

  return { updated: Object.keys(patch) };
};
