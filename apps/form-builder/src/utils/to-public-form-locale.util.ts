import PUBLIC_FORM_MESSAGES from 'src/constants/public-form-messages.json';

const LOCALES = Object.keys(PUBLIC_FORM_MESSAGES);

// The language a submission says it was shown in, when the form exists in
// it. Anything else is dropped: it is stored with a consent as proof.
export const toPublicFormLocale = (value: unknown): string | undefined =>
  typeof value === 'string' ? LOCALES.find((locale) => locale.toLowerCase() === value.toLowerCase()) : undefined;
