import { describe, expect, it } from 'vitest';

import { parseCheckoutRequest } from 'src/utils/parse-checkout-request.util';

const PAYMENT_ID = '3f0c2a6e-5b1d-4c8e-9a7f-2d4b6c8e0a1b';

describe('parseCheckoutRequest', () => {
  it('accepts a payment id with optional https return addresses and a locale', () => {
    expect(parseCheckoutRequest({ paymentId: ` ${PAYMENT_ID} `, successUrl: 'https://site.test/ok', cancelUrl: 'https://site.test/no', locale: 'nl' })).toEqual({
      ok: true,
      input: { paymentId: PAYMENT_ID, successUrl: 'https://site.test/ok', cancelUrl: 'https://site.test/no', locale: 'nl' },
    });
    expect(parseCheckoutRequest({ paymentId: PAYMENT_ID })).toEqual({ ok: true, input: { paymentId: PAYMENT_ID } });
  });

  it('leaves out the email address on record only when asked', () => {
    const paymentId = '11111111-1111-4111-8111-111111111111';

    expect(parseCheckoutRequest({ paymentId, prefillEmail: false })).toEqual({ ok: true, input: { paymentId, prefillEmail: false } });
    expect(parseCheckoutRequest({ paymentId, prefillEmail: true })).toEqual({ ok: true, input: { paymentId } });
  });

  it('refuses a payment id that is missing or not a UUID, such as a path to another object', () => {
    expect(parseCheckoutRequest({})).toMatchObject({ ok: false });
    expect(parseCheckoutRequest({ paymentId: 42 })).toMatchObject({ ok: false });
    expect(parseCheckoutRequest({ paymentId: `../donations/${PAYMENT_ID}` })).toMatchObject({ ok: false });
    expect(parseCheckoutRequest({ paymentId: `${PAYMENT_ID}?depth=2` })).toMatchObject({ ok: false });
  });

  it('refuses return addresses that are not https', () => {
    expect(parseCheckoutRequest({ paymentId: PAYMENT_ID, successUrl: 'http://site.test/ok' })).toMatchObject({ ok: false });
    expect(parseCheckoutRequest({ paymentId: PAYMENT_ID, cancelUrl: 'javascript:alert(1)' })).toMatchObject({ ok: false });
    expect(parseCheckoutRequest({ paymentId: PAYMENT_ID, cancelUrl: '/relative' })).toMatchObject({ ok: false });
    expect(parseCheckoutRequest({ paymentId: PAYMENT_ID, successUrl: 7 })).toMatchObject({ ok: false });
  });
});
