import { type RestRecord } from 'src/twenty-client/rest-records';
import { paymentEffects, type StatusChange } from 'src/utils/payment-effects.util';
import { updateInChunks } from 'src/utils/update-in-chunks.util';

type Records = {
  getOrFail: (namePlural: string, id: string) => Promise<RestRecord | null>;
  list: (namePlural: string, filter: string) => Promise<RestRecord[]>;
  update: (namePlural: string, id: string, data: Record<string, unknown>) => Promise<void>;
};

// Brings the registrations, memberships and orders of a payment in line with
// the status the payment has now. Events can arrive late or out of order, so
// the status an event carries is not trusted.
export const applyPaymentStatus = async (records: Records, paymentId: string): Promise<{ updated: number }> => {
  const payment = await records.getOrFail('payments', paymentId);

  if (!payment || typeof payment.status !== 'string' || payment.status === '') {
    return { updated: 0 };
  }

  const effects = paymentEffects(payment.status);
  const byPayment = `paymentId[eq]:"${paymentId}"`;
  let updated = 0;
  let failed = 0;

  // One record that cannot be updated does not stop the others.
  const setAll = async (namePlural: string, isBehind: (record: RestRecord) => boolean, patch: Record<string, string>) => {
    const behind = (await records.list(namePlural, byPayment)).filter(isBehind);
    const result = await updateInChunks(behind, ({ id }) => records.update(namePlural, id, patch));

    updated += result.updated;
    failed += result.failed;
  };

  const follow = async (namePlural: string, change: StatusChange) => {
    if (change) {
      await setAll(namePlural, (record) => change.from.includes(String(record.status)), { status: change.to });
    }
  };

  await setAll('registrations', (record) => record.paymentStatus !== effects.registrationPaymentStatus, {
    paymentStatus: effects.registrationPaymentStatus,
  });
  await follow('memberships', effects.membership);
  await follow('orders', effects.order);

  if (failed > 0) {
    throw new Error(`${failed} records of payment ${paymentId} could not be updated`);
  }

  return { updated };
};
