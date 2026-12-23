import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import stripeWebhook from 'src/logic-functions/stripe-webhook';

const NOW = Math.floor(Date.now() / 1000);
const BODY = JSON.stringify({
  type: 'checkout.session.completed',
  created: NOW,
  data: {
    object: {
      id: 'cs_1',
      payment_status: 'paid',
      payment_intent: 'pi_1',
      amount_total: 21000,
      currency: 'eur',
      metadata: { paymentId: '3f0c2a6e-5b1d-4c8e-9a7f-2d4b6c8e0a1b' },
    },
  },
});
const SIGNATURE = `t=${NOW},v1=${createHmac('sha256', 'whsec').update(`${NOW}.${BODY}`).digest('hex')}`;

describe('stripe-webhook route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('answers 500 when Twenty cannot be read, so Stripe sends the event again', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec');
    vi.stubEnv('TWENTY_API_URL', 'https://twenty.test');
    vi.stubEnv('TWENTY_APP_ACCESS_TOKEN', 'token');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = (await stripeWebhook.config.handler({ rawBody: BODY, headers: { 'stripe-signature': SIGNATURE } } as never, {} as never)) as {
      status: number;
      body: string;
    };

    expect(response.status).toBe(500);
    expect(JSON.parse(response.body)).toEqual({ received: false, handled: false });
  });
});
