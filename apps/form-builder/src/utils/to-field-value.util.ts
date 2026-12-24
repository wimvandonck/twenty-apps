import { CURRENCY_CODES } from 'src/constants/currency-codes';
import { MAX_TEXT_LENGTH } from 'src/constants/max-text-length';
import { type FormField } from 'src/types/form-field';
import { type PublicFormMessages } from 'src/types/public-form-messages';

// What Twenty accepts as an email address.
const EMAIL = /^(?!\.)(?!.*\.\.)[A-Za-z0-9_'+\-.]*[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Whole numbers stay exact up to here; an amount is stored in millionths.
const MAX_NUMBER = Number.MAX_SAFE_INTEGER;
const MAX_AMOUNT = 1_000_000_000;
const PHONE = /^\+?[\d\s()./-]+$/;
const MIN_PHONE_DIGITS = 7;
const LOCAL_PHONE_COUNTRY = 'BE';
const WEB_ADDRESS = /^https?:\/\//i;
// No dots inside the parts: with them a long text could be split in so many ways
// that checking it takes minutes.
const DOMAIN = /^[^\s/:?#@.]+(\.[^\s/:?#@.]+)+([:/?#]\S*)?$/;

type FieldValue =
  | { status: 'EMPTY' }
  | { status: 'INVALID'; reason: keyof PublicFormMessages }
  | { status: 'VALID'; value: unknown };

const asTrimmedText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MAX_TEXT_LENGTH) : '';

const asParts = (value: unknown): Record<string, string> =>
  typeof value === 'object' && value !== null
    ? Object.fromEntries(
        Object.entries(value).map(([key, part]) => [key, asTrimmedText(part)]),
      )
    : {};

const EMPTY: FieldValue = { status: 'EMPTY' };
const valid = (value: unknown): FieldValue => ({ status: 'VALID', value });
const invalid = (reason: keyof PublicFormMessages): FieldValue => ({ status: 'INVALID', reason });

const isCalendarDate = (text: string): boolean => {
  const date = new Date(`${text}T00:00:00.000Z`);

  return DATE.test(text) && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
};

// A web address, with https:// added to one typed as "example.com", or null.
// Other schemes, such as javascript:, are never stored.
const toWebAddress = (text: string): string | null => {
  const address = WEB_ADDRESS.test(text) ? text : DOMAIN.test(text) ? `https://${text}` : null;

  return address !== null && !/\s/.test(address) && URL.canParse(address) ? address : null;
};

// A phone number the way Twenty takes it. It works out the country from a
// number that starts with + and refuses one without unless the country comes
// with it, so a number typed the local way is taken as a Belgian one.
const toPhone = (text: string): Record<string, string> | null => {
  const number = text.replace(/^00/, '+');

  if (!PHONE.test(number) || (number.match(/\d/g) ?? []).length < MIN_PHONE_DIGITS) {
    return null;
  }

  return number.startsWith('+')
    ? { primaryPhoneNumber: number }
    : { primaryPhoneNumber: number, primaryPhoneCountryCode: LOCAL_PHONE_COUNTRY };
};

// Converts one posted value into the shape Twenty stores for the field type.
export const toFieldValue = (field: FormField, raw: unknown): FieldValue => {
  const text = asTrimmedText(raw);
  const optionValues = (field.options ?? []).map(({ value }) => value);

  switch (field.type) {
    case 'TEXT':
      return text === '' ? EMPTY : valid(text);
    case 'RICH_TEXT':
      return text === '' ? EMPTY : valid({ markdown: text });
    case 'NUMBER': {
      const number = Number(text);

      if (text === '') return EMPTY;

      return Number.isFinite(number) && Math.abs(number) <= MAX_NUMBER ? valid(number) : invalid('invalidNumber');
    }
    case 'BOOLEAN':
      // An unticked box of a required field is empty, so it must be ticked;
      // otherwise it is written, so an update can untick the stored value.
      return raw === true ? valid(true) : raw === false && !field.required ? valid(false) : EMPTY;
    case 'DATE':
      if (text === '') return EMPTY;

      return isCalendarDate(text) ? valid(text) : invalid('invalidDate');
    case 'DATE_TIME': {
      if (text === '') return EMPTY;

      const time = Date.parse(text);

      return Number.isNaN(time)
        ? invalid('invalidDateTime')
        : valid(new Date(time).toISOString());
    }
    case 'SELECT':
    case 'RELATION':
      if (text === '') return EMPTY;

      return optionValues.includes(text) ? valid(text) : invalid('invalidChoice');
    case 'MULTI_SELECT': {
      const values = Array.isArray(raw) ? raw.map(asTrimmedText) : [];

      if (values.length === 0) return EMPTY;

      return values.every((value) => optionValues.includes(value))
        ? valid(values)
        : invalid('invalidChoice');
    }
    case 'EMAILS':
      if (text === '') return EMPTY;

      return EMAIL.test(text)
        ? valid({ primaryEmail: text.toLowerCase() })
        : invalid('invalidEmail');
    case 'PHONES': {
      if (text === '') return EMPTY;

      const phone = toPhone(text);

      return phone === null ? invalid('invalidPhone') : valid(phone);
    }
    case 'LINKS': {
      if (text === '') return EMPTY;

      const address = toWebAddress(text);

      return address === null ? invalid('invalidLink') : valid({ primaryLinkUrl: address, primaryLinkLabel: '' });
    }
    case 'FULL_NAME': {
      const { firstName = '', lastName = '' } = asParts(raw);

      return firstName === '' && lastName === '' ? EMPTY : valid({ firstName, lastName });
    }
    case 'CURRENCY': {
      const { amount = '', currencyCode = '' } = asParts(raw);
      const number = Number(amount);

      if (amount === '') return EMPTY;
      if (!Number.isFinite(number) || Math.abs(number) > MAX_AMOUNT) return invalid('invalidNumber');
      if (!CURRENCY_CODES.includes(currencyCode)) return invalid('invalidCurrency');

      return valid({ amountMicros: Math.round(number * 1_000_000), currencyCode });
    }
    case 'PAGE_BREAK':
      return EMPTY;
    case 'ADDRESS': {
      const { street = '', city = '', postcode = '', country = '' } = asParts(raw);

      return [street, city, postcode, country].every((part) => part === '')
        ? EMPTY
        : valid({
            addressStreet1: street,
            addressCity: city,
            addressPostcode: postcode,
            addressCountry: country,
          });
    }
  }
};
