import { type RestRecord } from 'src/twenty-client/rest-records';
import { fillMembership } from 'src/utils/fill-membership.util';
import { today } from 'src/utils/today.util';
import { updateInChunks } from 'src/utils/update-in-chunks.util';

type Records = {
  getOrFail: (namePlural: string, id: string) => Promise<RestRecord | null>;
  list: (namePlural: string, filter: string) => Promise<RestRecord[]>;
  update: (namePlural: string, id: string, data: Record<string, unknown>) => Promise<void>;
};

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

const IDS_PER_REQUEST = 50;

const BEHIND_A_PAID_PAYMENT: Array<[string, string, Record<string, string>]> = [
  ['registrations', 'paymentStatus[in]:[UNPAID,NOT_REQUIRED]', { paymentStatus: 'PAID' }],
  ['memberships', 'status[eq]:PENDING', { status: 'ACTIVE' }],
  ['orders', 'status[eq]:OPEN', { status: 'PAID' }],
];

// Finishes what the reactions to the last two days' changes could not, for
// example during an outage of Twenty. Older records are left alone, and so are
// refunds: a membership or order someone kept on purpose must not be cancelled.
export const catchUp = async (records: Records, now: Date): Promise<{ failed: number }> => {
  const since = new Date(now.getTime() - TWO_DAYS_MS).toISOString();
  const withoutEnd = await records.list(
    'memberships',
    `and(endsOn[is]:NULL,membershipTypeId[is]:NOT_NULL,createdAt[gte]:"${since}")`,
  );
  // One that has a name and a start was filled in before: its end date was
  // emptied on purpose.
  const unfinished = withoutEnd.filter(({ name, startsOn }) => !name || !startsOn);
  const memberships = await updateInChunks(
    unfinished,
    ({ id, createdAt }) => fillMembership(records, id, today(typeof createdAt === 'string' ? new Date(createdAt) : now)),
    5,
  );
  const paid = new Set((await records.list('payments', `and(status[eq]:PAID,updatedAt[gte]:"${since}")`)).map(({ id }) => id));
  let failed = memberships.failed;

  const newlyLinked = new Set<string>();

  // Asks for the records that are behind instead of per payment, which would
  // run into Twenty's limit on requests.
  for (const [namePlural, behind, patch] of BEHIND_A_PAID_PAYMENT) {
    const linked = await records.list(namePlural, `and(paymentId[is]:NOT_NULL,${behind})`);
    // A new record can point at a payment that was paid long before.
    const recent = linked.filter(({ createdAt }) => typeof createdAt === 'string' && createdAt >= since);
    const unknown = [...new Set(recent.map(({ paymentId }) => String(paymentId)))].filter((id) => !paid.has(id));

    for (let start = 0; start < unknown.length; start += IDS_PER_REQUEST) {
      const ids = unknown.slice(start, start + IDS_PER_REQUEST).map((id) => `"${id}"`);
      const paidEarlier = await records.list('payments', `and(status[eq]:PAID,id[in]:[${ids.join(',')}])`);

      paidEarlier.forEach(({ id }) => newlyLinked.add(id));
    }

    const isPaid = ({ paymentId, createdAt }: RestRecord) =>
      paid.has(String(paymentId)) || (newlyLinked.has(String(paymentId)) && String(createdAt) >= since);
    const result = await updateInChunks(
      linked.filter(isPaid),
      ({ id }) => records.update(namePlural, id, patch),
    );

    failed += result.failed;
  }

  return { failed };
};
