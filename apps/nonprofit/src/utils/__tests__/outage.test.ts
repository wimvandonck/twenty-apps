import { RestApiClient } from 'twenty-client-sdk/rest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import onMembershipTypeChanged from 'src/logic-functions/on-membership-type-changed';
import { restRecords, type RestRecord } from 'src/twenty-client/rest-records';
import { applyLinkedPayment } from 'src/utils/apply-linked-payment.util';
import { applyPaymentStatus } from 'src/utils/apply-payment-status.util';
import { catchUp } from 'src/utils/catch-up.util';
import { fillMembership } from 'src/utils/fill-membership.util';

const TYPE = { id: 'type', name: 'Standard', duration: 'ONE_YEAR', price: { amountMicros: 25_000_000, currencyCode: 'EUR' } };

const world = (tables: Record<string, RestRecord[]>, isDown: (namePlural: string) => boolean = () => false) => {
  const read = (namePlural: string) => {
    if (isDown(namePlural)) {
      throw new Error('Twenty answered 429');
    }

    return tables[namePlural] ?? [];
  };

  return {
    getOrFail: vi.fn(async (namePlural: string, id: string) => read(namePlural).find((record) => record.id === id) ?? null),
    list: vi.fn(async (namePlural: string, _filter: string) => read(namePlural)),
    update: vi.fn(async (namePlural: string, id: string, data: Record<string, unknown>) => {
      const record = (tables[namePlural] ?? []).find((candidate) => candidate.id === id);

      if (record?.locked) {
        throw new Error('This record cannot be updated');
      }

      Object.assign(record ?? {}, data);
    }),
  };
};

describe('when Twenty cannot be read or written for a moment', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('does not fill a membership without its type, which would never expire', async () => {
    const membership: RestRecord = { id: 'm', membershipTypeId: 'type', startsOn: '2026-05-01' };
    let isDown = true;
    const records = world({ memberships: [membership], membershipTypes: [TYPE] }, (name) => isDown && name === 'membershipTypes');

    await expect(fillMembership(records, 'm', '2026-05-01')).rejects.toThrow('429');
    expect(records.update).not.toHaveBeenCalled();

    isDown = false;
    await fillMembership(records, 'm', '2026-05-02');
    expect(membership).toMatchObject({ name: 'Standard', startsOn: '2026-05-01', endsOn: '2027-04-30', amount: TYPE.price });
  });

  it('gives a membership its end and amount once its type is chosen', async () => {
    const membership: RestRecord = { id: 'm', startsOn: null };
    const records = world({ memberships: [membership], membershipTypes: [TYPE] });

    await fillMembership(records, 'm', '2026-05-01');
    expect(membership.endsOn).toBeUndefined();

    membership.membershipTypeId = 'type';
    await fillMembership(records, 'm', '2026-05-03');
    expect(membership).toMatchObject({ startsOn: '2026-05-01', endsOn: '2027-04-30', amount: TYPE.price });
    expect(onMembershipTypeChanged.config.databaseEventTriggerSettings).toEqual({
      eventName: 'membership.updated',
      updatedFields: ['membershipTypeId'],
    });
  });

  it('asks Twenty to run a payment link again', async () => {
    const records = world({ registrations: [{ id: 'r', paymentStatus: 'UNPAID' }] }, (name) => name === 'payments');

    await expect(applyLinkedPayment('registrations', 'r', 'p', records)).rejects.toMatchObject({ name: 'RetryableLogicFunctionError' });
  });

  it('updates the other records of a payment when one fails, and says so', async () => {
    const tables = {
      payments: [{ id: 'p', status: 'PAID' }],
      registrations: [
        { id: 'r1', paymentStatus: 'UNPAID', locked: true },
        { id: 'r2', paymentStatus: 'UNPAID' },
      ],
      orders: [{ id: 'o', status: 'OPEN' }],
    };

    await expect(applyPaymentStatus(world(tables), 'p')).rejects.toThrow('1 records of payment p');
    expect(tables.registrations[1].paymentStatus).toBe('PAID');
    expect(tables.orders[0].status).toBe('PAID');
  });

  it('finishes memberships and paid payments of the last two days at night', async () => {
    const tables = {
      memberships: [{ id: 'm', membershipTypeId: 'type', status: 'PENDING', paymentId: 'p', startsOn: '2026-05-01' }] as RestRecord[],
      membershipTypes: [TYPE],
      payments: [{ id: 'p', status: 'PAID' }],
      registrations: [
        { id: 'r', paymentStatus: 'UNPAID', paymentId: 'p' },
        { id: 'other', paymentStatus: 'UNPAID', paymentId: 'still-open' },
      ],
    };
    const records = world(tables);

    expect(await catchUp(records, new Date('2026-05-03T02:17:00Z'))).toEqual({ failed: 0 });
    expect(tables.memberships[0]).toMatchObject({ endsOn: '2027-04-30', status: 'ACTIVE' });
    expect(tables.registrations.map(({ paymentStatus }) => paymentStatus)).toEqual(['PAID', 'UNPAID']);
    expect(records.list.mock.calls.slice(0, 2)).toEqual([
      ['memberships', 'and(endsOn[is]:NULL,membershipTypeId[is]:NOT_NULL,createdAt[gte]:"2026-05-01T02:17:00.000Z")'],
      ['payments', 'and(status[eq]:PAID,updatedAt[gte]:"2026-05-01T02:17:00.000Z")'],
    ]);
  });

  it('finishes a new record that points at a payment paid long ago, and leaves an old one', async () => {
    const tables = {
      payments: [{ id: 'p', status: 'PAID' }],
      orders: [
        { id: 'new', status: 'OPEN', paymentId: 'p', createdAt: '2026-05-02T10:00:00.000Z' },
        { id: 'old', status: 'OPEN', paymentId: 'p', createdAt: '2026-01-02T10:00:00.000Z' },
      ],
    };
    const records = world(tables);

    records.list.mockImplementation(async (name: string, filter: string) =>
      filter.includes('updatedAt') ? [] : ((tables as Record<string, RestRecord[]>)[name] ?? []),
    );
    await catchUp(records, new Date('2026-05-03T02:17:00Z'));
    expect(tables.orders.map(({ status }) => status)).toEqual(['PAID', 'OPEN']);
    expect(records.list).toHaveBeenCalledWith('payments', 'and(status[eq]:PAID,id[in]:["p"])');
  });

  it('starts a forgotten membership on the day it was created, and leaves one without an end on purpose', async () => {
    const tables = {
      memberships: [
        { id: 'late', membershipTypeId: 'year', createdAt: '2026-12-31T10:00:00Z' },
        { id: 'open', membershipTypeId: 'year', createdAt: '2026-12-31T10:00:00Z', name: 'Ada', startsOn: '2026-12-31' },
      ] as RestRecord[],
      membershipTypes: [{ ...TYPE, id: 'year', duration: 'CALENDAR_YEAR' }],
    };

    await catchUp(world(tables), new Date('2027-01-01T01:17:00Z'));
    expect(tables.memberships[0]).toMatchObject({ startsOn: '2026-12-31', endsOn: '2026-12-31' });
    expect(tables.memberships[1].endsOn).toBeUndefined();
  });

  it('waits at night when Twenty refuses more requests, until its time is up', async () => {
    let time = 0;
    const fetchMock = async () => new Response('{"data":{"people":{"id":"x"}}}', { status: time < 60_000 ? 429 : 200 });
    const records = (stopWaitingAt: number) =>
      restRecords(new RestApiClient({ baseUrl: 'https://crm.test', token: 't', fetch: fetchMock as typeof fetch }), {
        stopWaitingAt,
        clock: () => time,
        sleep: async (ms) => void (time += ms),
      });

    await expect(records(30_000).getOrFail('people', 'x')).rejects.toThrow();
    expect(await records(270_000).getOrFail('people', 'x')).toEqual({ id: 'x' });
  });

  it('takes only a missing record for missing', async () => {
    const answering = (status: number) =>
      restRecords(new RestApiClient({ baseUrl: 'https://crm.test', token: 't', fetch: (async () => new Response('{}', { status })) as typeof fetch }));

    expect(await answering(404).getOrFail('people', 'x')).toBeNull();
    await expect(answering(429).getOrFail('people', 'x')).rejects.toThrow();
  });
});
