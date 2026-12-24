import { type StripeConfig } from 'src/types/stripe-config';
import { type StripeDeps } from 'src/types/stripe-deps';
import { type StripeEvent } from 'src/types/stripe-event';
import { paymentPatchForEvent } from 'src/utils/payment-patch-for-event.util';
import { sessionPaysPayment } from 'src/utils/session-pays-payment.util';
import { toPaymentMethod } from 'src/utils/to-payment-method.util';
import { verifyStripeSignature } from 'src/utils/verify-stripe-signature.util';

// Records the outcome of a Stripe Checkout on its payment. A paid payment is
// never set back by a late or repeated event. Throws when Twenty cannot be
// reached, so the route fails and Stripe sends the event again.
export const handleStripeWebhook = async (
  deps: StripeDeps,
  config: StripeConfig,
  rawBody: string,
  signature: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<{ status: 200 | 400; handled: boolean }> => {
  if (!config.webhookSecret || !verifyStripeSignature(rawBody, signature, config.webhookSecret, nowSeconds)) {
    return { status: 400, handled: false };
  }

  let event: StripeEvent;

  try {
    event = JSON.parse(rawBody) as StripeEvent;
  } catch {
    return { status: 400, handled: false };
  }

  const change = paymentPatchForEvent(event);
  const payment = change ? await deps.getPayment(change.paymentId) : null;

  if (!change) {
    return { status: 200, handled: false };
  }

  const isPaid = change.patch.status === 'PAID';

  if (!payment || payment.status === 'PAID' || payment.status === 'REFUNDED') {
    const isRepeat =
      payment !== null && payment.providerPaymentId !== null && payment.providerPaymentId === (change.paymentIntentId ?? change.sessionId);

    // Money nobody expects: only a person can decide to refund it.
    if (isPaid && !isRepeat) {
      console.error(
        `Stripe received money through checkout ${change.sessionId} (${change.paymentIntentId}) for payment ${change.paymentId}, which ${payment ? `is already ${payment.status.toLowerCase()}` : 'no longer exists'}: check whether it has to be refunded`,
      );
    }

    return { status: 200, handled: false };
  }

  // A cancelled payment stays cancelled, unless it was paid after all.
  if (payment.status === 'CANCELLED' && !isPaid) {
    return { status: 200, handled: false };
  }

  // Events can arrive out of order: a bank payment that failed is not on its way again.
  if (payment.status === 'FAILED' && change.patch.status === 'PENDING' && payment.providerPaymentId === change.paymentIntentId) {
    return { status: 200, handled: false };
  }

  // Only the current checkout changes a payment that is not paid: a late
  // expiry of an older one must not make it payable again. Money received
  // through any checkout is recorded.
  const isCurrent =
    payment.providerPaymentId === null ||
    payment.providerPaymentId === change.sessionId ||
    payment.providerPaymentId === change.paymentIntentId;

  if (!isCurrent && !isPaid) {
    return { status: 200, handled: false };
  }

  // Retrying cannot repair another amount, so Stripe gets a 200.
  if (isPaid && !sessionPaysPayment(event.data?.object ?? {}, payment)) {
    console.error(
      `Stripe checkout ${change.sessionId} was paid, but not for the amount of payment ${payment.id}: the payment is not marked paid`,
      {
        expected: { amountMicros: payment.amountMicros, currencyCode: payment.currencyCode },
        received: { amountTotal: event.data?.object?.amount_total, currency: event.data?.object?.currency },
      },
    );

    return { status: 200, handled: false };
  }

  const patch = { ...change.patch };

  if (isPaid && change.paymentIntentId) {
    const methodType = await deps.fetchPaymentMethodType(change.paymentIntentId).catch(() => null);

    if (methodType) {
      patch.method = toPaymentMethod(methodType);
    }
  }

  await deps.updatePayment(payment.id, patch);

  return { status: 200, handled: true };
};
