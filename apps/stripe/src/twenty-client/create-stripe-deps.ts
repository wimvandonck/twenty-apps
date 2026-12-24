import { RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';

import { fetchPaymentMethodType } from 'src/stripe-client/fetch-payment-method-type';
import { stripeRequest } from 'src/stripe-client/stripe-request';
import { type StripeConfig } from 'src/types/stripe-config';
import { type PaymentRecord, type StripeDeps } from 'src/types/stripe-deps';
import { isUuid } from 'src/utils/is-uuid.util';

type OneResponse = { data: Record<string, (Record<string, unknown> & { id: string }) | null> };

// Null only for a record that does not exist. Any other failure is thrown, so
// an outage of Twenty is never taken for a missing payment.
const getOne = async (client: RestApiClient, namePlural: string, id: string) => {
  if (!isUuid(id)) {
    return null;
  }

  try {
    return Object.values((await client.get<OneResponse>(`/rest/${namePlural}/${id}`)).data)[0] ?? null;
  } catch (error) {
    if (error instanceof RestApiClientError &&
        (error.status === 404 || (error.status === 400 && /not found/i.test(JSON.stringify(error.body ?? ''))))) {
      return null;
    }

    throw error;
  }
};

// The payments of the Nonprofit app over Twenty's REST API, and Stripe's API.
export const createStripeDeps = (config: StripeConfig, client: RestApiClient = new RestApiClient()): StripeDeps => ({
  getPayment: async (id): Promise<PaymentRecord | null> => {
    const payment = await getOne(client, 'payments', id);

    if (!payment) {
      return null;
    }

    const amount = (payment.amount ?? {}) as { amountMicros?: number | null; currencyCode?: string | null };
    const payer = typeof payment.payerId === 'string' ? await getOne(client, 'people', payment.payerId) : null;
    const email = (payer?.emails as { primaryEmail?: string } | undefined)?.primaryEmail;

    return {
      id: payment.id,
      name: typeof payment.name === 'string' ? payment.name : '',
      status: typeof payment.status === 'string' ? payment.status : '',
      amountMicros: typeof amount.amountMicros === 'number' ? amount.amountMicros : null,
      currencyCode: amount.currencyCode ?? null,
      payerEmail: email && email !== '' ? email : null,
      providerPaymentId: typeof payment.providerPaymentId === 'string' && payment.providerPaymentId !== '' ? payment.providerPaymentId : null,
    };
  },
  updatePayment: async (id, patch) => {
    await client.patch(`/rest/payments/${id}`, patch);
  },
  createCheckoutSession: (params) =>
    stripeRequest<{ id: string; url: string }>(config.secretKey ?? '', 'POST', '/checkout/sessions', params),
  expireCheckoutSession: async (sessionId) => {
    await stripeRequest(config.secretKey ?? '', 'POST', `/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, new URLSearchParams());
  },
  fetchPaymentMethodType: (paymentIntentId) => fetchPaymentMethodType(config.secretKey ?? '', paymentIntentId),
});
