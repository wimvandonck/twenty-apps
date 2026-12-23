import { createHash, timingSafeEqual } from 'node:crypto';

// The webhook is public; a short token could be guessed.
export const MIN_WEBHOOK_TOKEN_LENGTH = 24;

const digest = (value: string) => createHash('sha256').update(value).digest();

// Brevo webhooks carry the token in their address; compared in constant time.
export const isValidWebhookToken = (given: string | undefined, expected: string | null): boolean =>
  typeof given === 'string' &&
  expected !== null &&
  expected.length >= MIN_WEBHOOK_TOKEN_LENGTH &&
  timingSafeEqual(digest(given), digest(expected));
