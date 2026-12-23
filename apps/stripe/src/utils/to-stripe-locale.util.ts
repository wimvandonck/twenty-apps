// The languages Stripe Checkout has. Any other value makes Stripe refuse the
// checkout.
const SUPPORTED = [
  'bg', 'cs', 'da', 'de', 'el', 'en', 'en-GB', 'es', 'es-419', 'et', 'fi', 'fil', 'fr', 'fr-CA', 'hr', 'hu', 'id', 'it', 'ja', 'ko',
  'lt', 'lv', 'ms', 'mt', 'nb', 'nl', 'pl', 'pt', 'pt-BR', 'ro', 'ru', 'sk', 'sl', 'sv', 'th', 'tr', 'vi', 'zh', 'zh-HK', 'zh-TW',
];

const find = (locale: string) => SUPPORTED.find((supported) => supported.toLowerCase() === locale);

// The Checkout language for a visitor's locale: the same region when Stripe
// has it, else the language, else Stripe's own choice from the browser.
export const toStripeLocale = (locale: string): string => {
  const normalized = locale.trim().replace(/_/g, '-').toLowerCase();
  const language = normalized.split('-')[0];

  return find(normalized) ?? find(language === 'no' ? 'nb' : language) ?? 'auto';
};
