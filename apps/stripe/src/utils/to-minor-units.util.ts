// Currencies Stripe counts in whole units.
const ZERO_DECIMAL = ['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];

// Currencies Stripe counts in thousandths.
const THREE_DECIMAL = ['BHD', 'JOD', 'KWD', 'OMR', 'TND'];

// Twenty stores amounts in micros; Stripe wants the smallest currency unit.
export const toMinorUnits = (amountMicros: number, currencyCode: string): number => {
  const currency = currencyCode.toUpperCase();

  if (ZERO_DECIMAL.includes(currency)) {
    return Math.round(amountMicros / 1_000_000);
  }

  // Stripe refuses a three-decimal amount whose last digit is not 0.
  return THREE_DECIMAL.includes(currency) ? Math.round(amountMicros / 10_000) * 10 : Math.round(amountMicros / 10_000);
};
