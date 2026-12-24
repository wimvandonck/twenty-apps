import { type FormRecord } from 'src/types/form-record';

// Filled in by Twenty or by a default, also when the field itself is empty.
const PARTS_WITHOUT_CONTENT = [
  'currencyCode',
  'primaryPhoneCountryCode',
  'primaryPhoneCallingCode',
  'primaryLinkLabel',
  // The editor's own version of the text next to it.
  'blocknote',
];

export const isEmptyValue = (value: unknown): boolean => {
  if (value === null || value === undefined || value === '') {
    return true;
  }

  if (Array.isArray(value)) {
    return value.length === 0;
  }

  return (
    typeof value === 'object' &&
    Object.entries(value).every(([part, content]) => PARTS_WITHOUT_CONTENT.includes(part) || isEmptyValue(content))
  );
};

// What a submission may write on a record that existed already. Anyone can
// send a form with somebody else's email address, so what is known already
// stays, unless the form's author chose to overwrite it. A field with several
// parts, such as an address, is filled as a whole or not at all. An unticked
// box can still be ticked: nobody filled that in.
export const keepEmptyFields = (
  record: FormRecord,
  data: Record<string, unknown>,
  existing: Record<string, unknown>,
): Record<string, unknown> =>
  record.overwrite === true
    ? data
    : Object.fromEntries(Object.entries(data).filter(([name]) => existing[name] === false || isEmptyValue(existing[name])));
