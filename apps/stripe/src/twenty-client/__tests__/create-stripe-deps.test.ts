import { type RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';
import { describe, expect, it, vi } from 'vitest';

import { createStripeDeps } from 'src/twenty-client/create-stripe-deps';
import { type StripeConfig } from 'src/types/stripe-config';

const CONFIG: StripeConfig = { secretKey: 'sk_test', webhookSecret: 'whsec', paymentMethods: [], publicBaseUrl: 'https://acme.withtwenty.com' };
const PAYMENT_ID = '3f0c2a6e-5b1d-4c8e-9a7f-2d4b6c8e0a1b';
const PAYER_ID = '9b2e4d6f-1a3c-4e5f-8b7d-6c5a4e3f2d1c';

const clientThatFails = (status: number) => {
  const get = vi.fn(async () => Promise.reject(new RestApiClientError(`failed with status ${status}`, { status })));

  return { client: { get } as unknown as RestApiClient, get };
};

describe('createStripeDeps.getPayment', () => {
  it('gives null for a payment Twenty does not know', async () => {
    expect(await createStripeDeps(CONFIG, clientThatFails(404).client).getPayment(PAYMENT_ID)).toBeNull();
  });

  it('fails when Twenty cannot answer, so the caller does not take the payment for missing', async () => {
    await expect(createStripeDeps(CONFIG, clientThatFails(500).client).getPayment(PAYMENT_ID)).rejects.toMatchObject({ status: 500 });
    await expect(createStripeDeps(CONFIG, clientThatFails(429).client).getPayment(PAYMENT_ID)).rejects.toMatchObject({ status: 429 });

    const offline = { get: vi.fn(async () => Promise.reject(new TypeError('fetch failed'))) } as unknown as RestApiClient;

    await expect(createStripeDeps(CONFIG, offline).getPayment(PAYMENT_ID)).rejects.toThrow('fetch failed');
  });

  it('asks Twenty for nothing when the id is not a UUID', async () => {
    const { client, get } = clientThatFails(500);

    expect(await createStripeDeps(CONFIG, client).getPayment('../donations/3f0c2a6e-5b1d-4c8e-9a7f-2d4b6c8e0a1b')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('reads the amount and the payer of a payment', async () => {
    const get = vi.fn(async (path: string) =>
      path.startsWith('/rest/payments/')
        ? { data: { payment: { id: PAYMENT_ID, name: 'Tickets', status: 'OPEN', amount: { amountMicros: 21_000_000, currencyCode: 'EUR' }, payerId: PAYER_ID } } }
        : { data: { person: { id: PAYER_ID, emails: { primaryEmail: 'ann@example.org' } } } },
    );

    expect(await createStripeDeps(CONFIG, { get } as unknown as RestApiClient).getPayment(PAYMENT_ID)).toEqual({
      id: PAYMENT_ID,
      name: 'Tickets',
      status: 'OPEN',
      amountMicros: 21_000_000,
      currencyCode: 'EUR',
      payerEmail: 'ann@example.org',
      providerPaymentId: null,
    });
  });
});
