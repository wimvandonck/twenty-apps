import { restRecords, type RestRecord } from 'src/twenty-client/rest-records';
import { linkedPaymentPatch, type PaidObject } from 'src/utils/linked-payment-patch.util';
import { retrying } from 'src/utils/retrying.util';

type Records = {
  getOrFail: (namePlural: string, id: string) => Promise<RestRecord | null>;
  update: (namePlural: string, id: string, data: Record<string, unknown>) => Promise<void>;
};

// Brings a record that now points at a payment in line with that payment.
const takeOverStatus = async (records: Records, namePlural: PaidObject, recordId: string, paymentId: string) => {
  const [payment, record] = await Promise.all([
    records.getOrFail('payments', paymentId),
    records.getOrFail(namePlural, recordId),
  ]);

  if (!payment || !record) {
    return { updated: false };
  }

  const patch = linkedPaymentPatch(
    namePlural,
    { status: record.status, paymentStatus: record.paymentStatus },
    String(payment.status),
  );

  if (Object.keys(patch).length > 0) {
    await records.update(namePlural, recordId, patch);
  }

  return { updated: Object.keys(patch).length > 0 };
};

export const applyLinkedPayment = async (
  namePlural: PaidObject,
  recordId: string,
  paymentId: string | null | undefined,
  records: Records = restRecords(),
) => (paymentId ? retrying(() => takeOverStatus(records, namePlural, recordId, paymentId)) : { updated: false });
