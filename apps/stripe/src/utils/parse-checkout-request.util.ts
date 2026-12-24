import { isUuid } from 'src/utils/is-uuid.util';
import { type StartCheckoutInput } from 'src/utils/start-checkout.util';

export type CheckoutRequest = { ok: true; input: StartCheckoutInput } | { ok: false; error: string };

const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);

const isHttpsUrl = (value: string) => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

// The body of a checkout request. The payment id goes into the address of a
// REST call, so only a UUID is let through.
export const parseCheckoutRequest = (body: Record<string, unknown>): CheckoutRequest => {
  const paymentId = text(body.paymentId);

  if (!paymentId) {
    return { ok: false, error: 'paymentId is required' };
  }

  if (!isUuid(paymentId)) {
    return { ok: false, error: 'paymentId must be a UUID' };
  }

  const urls: Record<string, string> = {};

  for (const key of ['successUrl', 'cancelUrl'] as const) {
    if (body[key] === undefined || body[key] === null || body[key] === '') {
      continue;
    }

    const url = text(body[key]);

    if (!url || !isHttpsUrl(url)) {
      return { ok: false, error: `${key} must be an https address` };
    }

    urls[key] = url;
  }

  const locale = text(body.locale);

  return { ok: true, input: { paymentId, ...urls, ...(locale ? { locale } : {}), ...(body.prefillEmail === false ? { prefillEmail: false } : {}) } };
};
