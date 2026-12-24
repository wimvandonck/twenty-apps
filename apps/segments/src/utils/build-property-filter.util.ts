import { type PropertyOperator } from 'src/types/segment-definition';
import { toNumber } from 'src/utils/to-number.util';

// The part of a composite field that holds the value people search on.
const SUBFIELDS: Record<string, string> = {
  EMAILS: 'primaryEmail',
  PHONES: 'primaryPhoneNumber',
  LINKS: 'primaryLinkUrl',
  ADDRESS: 'addressCity',
};

export const TEXT_TYPES = ['TEXT', 'EMAILS', 'PHONES', 'LINKS', 'ADDRESS'];
export const PROPERTY_FIELD_TYPES = [...TEXT_TYPES, 'NUMBER', 'SELECT', 'MULTI_SELECT', 'BOOLEAN', 'DATE', 'DATE_TIME'];

// Which operators make sense for a field type.
export const operatorsFor = (type: string): PropertyOperator[] => {
  if (TEXT_TYPES.includes(type)) return ['CONTAINS', 'IS', 'IS_NOT', 'IS_EMPTY', 'IS_NOT_EMPTY'];
  if (type === 'NUMBER') return ['IS', 'IS_NOT', 'GTE', 'LTE', 'IS_EMPTY', 'IS_NOT_EMPTY'];
  if (type === 'SELECT') return ['IS', 'IS_NOT', 'IS_EMPTY', 'IS_NOT_EMPTY'];
  if (type === 'MULTI_SELECT') return ['CONTAINS', 'IS_EMPTY', 'IS_NOT_EMPTY'];
  if (type === 'BOOLEAN') return ['IS'];
  if (type === 'DATE' || type === 'DATE_TIME') return ['GTE', 'LTE', 'IS_EMPTY', 'IS_NOT_EMPTY'];
  return [];
};

// Characters that stand for any text in ilike are meant as themselves.
const escapePattern = (value: string) => value.replace(/[\\%_]/g, '\\$&');

// The day after a day or an "@today" date, or null for anything else.
const dayAfter = (value: string): string | null => {
  if (/^@today([+-]\d+[dwMy])*$/.test(value)) return `${value}+1d`;

  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) : NaN;

  return Number.isNaN(day) ? null : new Date(day + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
};

export const needsValue = (operator: PropertyOperator) => operator !== 'IS_EMPTY' && operator !== 'IS_NOT_EMPTY';

// Builds Twenty's GraphQL filter for one condition on a person's own field. The
// filter is empty when the value is not a number and the field needs one.
export const buildPropertyFilter = (
  field: string,
  type: string,
  operator: PropertyOperator,
  value: string,
): Record<string, unknown> => {
  const wrap = (test: Record<string, unknown>) =>
    SUBFIELDS[type] ? { [field]: { [SUBFIELDS[type]]: test } } : { [field]: test };

  if (operator === 'IS_EMPTY') return wrap({ is: 'NULL' });
  if (operator === 'IS_NOT_EMPTY') return wrap({ is: 'NOT_NULL' });

  if (type === 'MULTI_SELECT') return wrap({ containsAny: [value] });

  const typed: unknown =
    type === 'NUMBER' ? toNumber(value) : type === 'BOOLEAN' ? value === 'true' : value;

  if (typed === null) return {};

  switch (operator) {
    case 'CONTAINS':
      return wrap({ ilike: `%${escapePattern(value)}%` });
    case 'IS':
      return wrap(TEXT_TYPES.includes(type) ? { ilike: escapePattern(value) } : { eq: typed });
    case 'IS_NOT':
      return wrap({ neq: typed });
    case 'GTE':
      return wrap({ gte: typed });
    case 'LTE': {
      // In a field with a time a day alone means its midnight, which would
      // leave out the day itself.
      const nextDay = type === 'DATE_TIME' ? dayAfter(value.trim()) : null;

      return wrap(nextDay ? { lt: nextDay } : { lte: typed });
    }
  }
};
