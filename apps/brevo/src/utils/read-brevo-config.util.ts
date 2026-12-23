import { MIN_WEBHOOK_TOKEN_LENGTH } from 'src/utils/is-valid-webhook-token.util';

const value = (raw: string | undefined) => (raw && raw.trim() !== '' ? raw.trim() : null);

// A webhook token that is too short counts as not set.
export const readBrevoConfig = (env: Record<string, string | undefined> = process.env) => {
  const webhookToken = value(env.BREVO_WEBHOOK_TOKEN);
  const isWebhookTokenTooShort = webhookToken !== null && webhookToken.length < MIN_WEBHOOK_TOKEN_LENGTH;

  return {
    apiKey: value(env.BREVO_API_KEY),
    webhookToken: isWebhookTokenTooShort ? null : webhookToken,
    isWebhookTokenTooShort,
    folderName: value(env.BREVO_FOLDER_NAME) ?? 'Twenty',
  };
};
