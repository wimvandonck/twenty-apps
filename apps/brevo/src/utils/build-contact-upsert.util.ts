import { type ContactInput, type ContactUpsert } from 'src/types/contact-input';
import { normalizeEmail } from 'src/utils/normalize-email.util';

export const PREFERENCES_URL_ATTRIBUTE = 'PREFERENCES_URL';

// The body of Brevo's create-contact call that also updates an existing contact.
export const buildContactUpsert = (input: ContactInput): ContactUpsert => ({
  email: normalizeEmail(input.email),
  attributes: {
    ...(input.firstName.trim() ? { FIRSTNAME: input.firstName.trim() } : {}),
    ...(input.lastName.trim() ? { LASTNAME: input.lastName.trim() } : {}),
    ...(input.preferencesUrl ? { [PREFERENCES_URL_ATTRIBUTE]: input.preferencesUrl } : {}),
    ...input.consents,
  },
  ...(input.listIds.length > 0 ? { listIds: input.listIds } : {}),
  updateEnabled: true,
});
