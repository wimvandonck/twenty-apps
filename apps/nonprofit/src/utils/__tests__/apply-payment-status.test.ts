import { describe, expect, it, vi } from 'vitest';

import { type RestRecord } from 'src/twenty-client/rest-records';
import { applyPaymentStatus } from 'src/utils/apply-payment-status.util';

const records = (payment: RestRecord | null, linked: Record<string, RestRecord[]>) => ({
  getOrFail: vi.fn(async () => payment),
  list: vi.fn(async (namePlural: string) => linked[namePlural] ?? []),
  update: vi.fn(async () => undefined),
});

describe('applyPaymentStatus', () => {
  it('passes the status the payment has now on to what it pays for', async () => {
    const r = records({ id: 'pay-1', status: 'PAID' }, {
      registrations: [{ id: 'reg-1', paymentStatus: 'UNPAID' }, { id: 'reg-2', paymentStatus: 'PAID' }],
      memberships: [{ id: 'mem-1', status: 'PENDING' }],
      orders: [{ id: 'ord-1', status: 'SHIPPED' }],
    });

    expect(await applyPaymentStatus(r, 'pay-1')).toEqual({ updated: 2 });
    expect(r.list).toHaveBeenCalledWith('registrations', 'paymentId[eq]:"pay-1"');
    expect(r.update).toHaveBeenCalledWith('registrations', 'reg-1', { paymentStatus: 'PAID' });
    expect(r.update).toHaveBeenCalledWith('memberships', 'mem-1', { status: 'ACTIVE' });
    expect(r.update).toHaveBeenCalledTimes(2);
  });

  it('leaves a paid registration paid when an older event arrives after the payment was paid', async () => {
    // The late event said PENDING; the payment itself is PAID by now.
    const r = records({ id: 'pay-1', status: 'PAID' }, { registrations: [{ id: 'reg-1', paymentStatus: 'PAID' }] });

    expect(await applyPaymentStatus(r, 'pay-1')).toEqual({ updated: 0 });
    expect(r.update).not.toHaveBeenCalled();
  });

  it('does nothing when the payment no longer exists', async () => {
    const r = records(null, { registrations: [{ id: 'reg-1', paymentStatus: 'PAID' }] });

    expect(await applyPaymentStatus(r, 'pay-1')).toEqual({ updated: 0 });
    expect(r.list).not.toHaveBeenCalled();
    expect(r.update).not.toHaveBeenCalled();
  });

  it('fails when the payment cannot be read, instead of guessing its status', async () => {
    const r = { ...records(null, {}), getOrFail: vi.fn(async () => Promise.reject(new Error('Twenty answered 500'))) };

    await expect(applyPaymentStatus(r, 'pay-1')).rejects.toThrow('Twenty answered 500');
    expect(r.update).not.toHaveBeenCalled();
  });
});
