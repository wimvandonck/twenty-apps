import { normalizeEmail } from 'src/utils/normalize-email.util';

type Unsubscribe = { email: string; listIds: number[] };

// The email and Brevo lists of an unsubscribe webhook event, or null for any
// other event.
export const parseUnsubscribe = (body: unknown): Unsubscribe | null => {
  if (typeof body !== 'object' || body === null) {
    return null;
  }

  const event = body as { event?: unknown; email?: unknown; list_id?: unknown };

  if (event.event !== 'unsubscribe' || typeof event.email !== 'string' || event.email.trim() === '') {
    return null;
  }

  return {
    email: normalizeEmail(event.email),
    listIds: Array.isArray(event.list_id) ? event.list_id.filter((id): id is number => typeof id === 'number') : [],
  };
};

// Every unsubscribe in a webhook call. Brevo sends one event, or a list of
// them when the webhook is batched.
export const parseUnsubscribes = (body: unknown): Unsubscribe[] =>
  (Array.isArray(body) ? body : [body]).flatMap((event) => parseUnsubscribe(event) ?? []);
