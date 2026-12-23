import { type RestRecord } from 'src/twenty-client/rest-records';
import { paymentEffects, type StatusChange } from 'src/utils/payment-effects.util';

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

  for (const registration of await records.list('registrations', byPayment)) {
    if (registration.paymentStatus !== effects.registrationPaymentStatus) {
      await records.update('registrations', registration.id, { paymentStatus: effects.registrationPaymentStatus });
      updated += 1;
    }
  }

  const follow = async (namePlural: string, change: StatusChange) => {
    if (!change) {
      return;
    }

    for (const record of await records.list(namePlural, byPayment)) {
      if (change.from.includes(String(record.status))) {
        await records.update(namePlural, record.id, { status: change.to });
        updated += 1;
      }
    }
  };

  await follow('memberships', effects.membership);
  await follow('orders', effects.order);

  return { updated };
};
