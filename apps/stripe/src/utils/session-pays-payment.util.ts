import { type PaymentRecord } from 'src/types/stripe-deps';
import { toMinorUnits } from 'src/utils/to-minor-units.util';

// Whether a Checkout Session collected exactly the amount of its payment.
// When Stripe let the payer pay in their own currency, the session's own
// amount is in that currency and the original one is in currency_conversion.
export const sessionPaysPayment = (session: Record<string, unknown>, payment: PaymentRecord): boolean => {
  const conversion = session.currency_conversion as { amount_total?: unknown; source_currency?: unknown } | null | undefined;
  const amount = conversion ? conversion.amount_total : session.amount_total;
  const currency = conversion ? conversion.source_currency : session.currency;

  return (
    payment.amountMicros !== null &&
    payment.currencyCode !== null &&
    typeof currency === 'string' &&
    currency.toLowerCase() === payment.currencyCode.toLowerCase() &&
    amount === toMinorUnits(payment.amountMicros, payment.currencyCode)
  );
};
