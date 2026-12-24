// A comma counts as a decimal sign with one or two digits after it; "1,250"
// could mean two things and is refused.
const PLAIN_NUMBER = /^-?\d+(\.\d+|,\d{1,2})?$/;

// The number someone typed, or null when it does not read as one.
export const toNumber = (value: string): number | null => {
  const text = value.trim();

  return PLAIN_NUMBER.test(text) ? Number(text.replace(',', '.')) : null;
};
