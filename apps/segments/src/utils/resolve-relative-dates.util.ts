const TOKEN = /^@(now|today)(?:([+-])(\d+)([dwMy]))?$/;

// Midnight UTC of today's date in Belgium, where the organizations work.
const todayInBelgium = (now: Date): Date =>
  new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(now)}T00:00:00.000Z`);

// 31 March minus one month is 28 February, not 3 March.
const addMonths = (date: Date, months: number) => {
  const day = date.getUTCDate();

  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);

  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();

  date.setUTCDate(Math.min(day, lastDay));
};

// Turns "@today-12M" into a date and "@now-7d" into a date and time,
// relative to now. Other values are returned unchanged.
export const resolveRelativeDate = (value: string, now: Date): string => {
  const match = TOKEN.exec(value);

  if (!match) {
    return value;
  }

  const [, anchor, sign, amountText, unit] = match;
  const date = anchor === 'today' ? todayInBelgium(now) : new Date(now.getTime());

  if (sign) {
    const amount = Number(amountText) * (sign === '-' ? -1 : 1);

    if (unit === 'd') date.setUTCDate(date.getUTCDate() + amount);
    if (unit === 'w') date.setUTCDate(date.getUTCDate() + amount * 7);
    if (unit === 'M') addMonths(date, amount);
    if (unit === 'y') addMonths(date, amount * 12);
  }

  return anchor === 'today' ? date.toISOString().slice(0, 10) : date.toISOString();
};

// Resolves every relative date in a filter, however deeply nested.
export const resolveRelativeDates = <T>(value: T, now: Date): T => {
  if (typeof value === 'string') {
    return resolveRelativeDate(value, now) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveRelativeDates(item, now)) as T;
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, resolveRelativeDates(item, now)]),
    ) as T;
  }

  return value;
};
