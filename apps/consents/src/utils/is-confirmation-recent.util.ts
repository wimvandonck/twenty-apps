import { CONFIRMATION_COOLDOWN_MS } from 'src/constants/confirmation-cooldown';
import { CONFIRMATION_VALIDITY_MS } from 'src/constants/confirmation-validity';
import { type AppConfig } from 'src/types/app-config';
import { type ConsentRecord } from 'src/types/consent-record';
import { verifyToken } from 'src/utils/verify-token.util';

const isRecent = (time: number, now: number) => !Number.isNaN(time) && now - time < CONFIRMATION_COOLDOWN_MS;

// Whether a pending consent got its confirmation mail within the cooldown.
// Without Brevo a workflow sends the mail when the link changes and nothing
// records the send, so there the age of the link itself counts.
export const isConfirmationRecent = (consent: ConsentRecord, config: AppConfig, now: number): boolean => {
  if (consent.status !== 'PENDING' || consent.confirmationUrl === null) {
    return false;
  }

  if (consent.confirmationSentAt !== null) {
    return isRecent(Date.parse(consent.confirmationSentAt), now);
  }

  if (config.brevoApiKey) {
    return false;
  }

  const token = consent.confirmationUrl.split('token=')[1] ?? '';
  const payload = verifyToken(token, config.signingSecret, now);

  return payload?.kind === 'confirm' && isRecent(payload.expiresAt - CONFIRMATION_VALIDITY_MS, now);
};
