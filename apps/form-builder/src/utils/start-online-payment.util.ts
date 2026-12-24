import { type CheckoutApi } from 'src/types/checkout-api';
import { type FormPayment } from 'src/types/form-payment';
import { type SubmissionResult } from 'src/types/submission-result';
import { describeError } from 'src/utils/describe-error.util';
import { withTimeout } from 'src/utils/with-timeout.util';

// The address to send the visitor to for paying online, or null. The
// submission is saved either way; a failing checkout leaves an open payment.
export const startOnlinePayment = async (
  api: CheckoutApi,
  payment: FormPayment | null,
  result: SubmissionResult,
  locale: string | undefined,
  // Longest wait for the checkout, so the visitor still gets an answer.
  timeoutMs = 30_000,
): Promise<string | null> => {
  if (!result.ok || !result.paymentId || payment?.checkout !== 'STRIPE') {
    return null;
  }

  try {
    const checkout = api.start({
      paymentId: result.paymentId,
      ...(locale ? { locale } : {}),
      ...(result.isPayerUnproven ? { prefillEmail: false as const } : {}),
    });

    return (await withTimeout(checkout, timeoutMs, 'The checkout took too long'))?.url ?? null;
  } catch (error) {
    console.error(`Online payment could not be started: ${describeError(error)}`);

    return null;
  }
};
