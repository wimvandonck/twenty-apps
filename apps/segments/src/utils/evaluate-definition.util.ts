import {
  type Condition,
  type Measure,
  type Operator,
  type RelatedCondition,
  type SegmentDefinition,
} from 'src/types/segment-definition';
import { type SegmentDeps } from 'src/types/segment-deps';
import { resolveRelativeDate, resolveRelativeDates, startOfDayInBelgium } from 'src/utils/resolve-relative-dates.util';

const PEOPLE_PER_REQUEST = 200;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// "SUM" of "amount.amountMicros" is the GraphQL field sumAmountAmountMicros.
export const aggregateFieldName = (measure: Measure): string =>
  measure.aggregate === 'COUNT'
    ? 'totalCount'
    : measure.aggregate.toLowerCase() + measure.field.split('.').map(capitalize).join('');

// A comma counts as a decimal sign with one or two digits after it; "1,250"
// could mean two things and is refused.
const PLAIN_NUMBER = /^-?\d+(\.\d+|,\d{1,2})?$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;
const ONLY_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Amounts are stored in millionths; definitions use whole units. Text is a
// number when it reads as one ("50") and a date otherwise.
const toComparable = (measure: Measure, value: number | string, now: Date): number => {
  const text = typeof value === 'string' ? value.trim() : '';

  if (typeof value === 'string' && !PLAIN_NUMBER.test(text)) {
    const date = resolveRelativeDate(text, now);
    // Date.parse would read "12,5" as a day in December.
    const time = ISO_DATE.test(date) ? Date.parse(date) : NaN;

    if (Number.isNaN(time)) {
      throw new Error(`"${value}" is not a number or a date`);
    }

    return time;
  }

  const number = Number(typeof value === 'string' ? text.replace(',', '.') : value);

  return measure.aggregate !== 'COUNT' && measure.field.endsWith('amountMicros') ? Math.round(number * 1_000_000) : number;
};

// A value that is a day, without a time, is compared with the day in Belgium
// a record falls on: 31 January at 3 pm is "on or before 31 January".
const isWholeDay = (value: number | string, now: Date): boolean =>
  typeof value === 'string' && ONLY_DATE.test(resolveRelativeDate(value.trim(), now));

const compare = (actual: number, operator: Operator, expected: number): boolean => {
  switch (operator) {
    case 'GTE':
      return actual >= expected;
    case 'GT':
      return actual > expected;
    case 'LTE':
      return actual <= expected;
    case 'LT':
      return actual < expected;
    case 'EQ':
      return actual === expected;
    case 'NEQ':
      return actual !== expected;
  }
};

const intersect = (sets: Set<string>[]): Set<string> => {
  if (sets.length === 0) {
    return new Set();
  }

  const [first, ...rest] = sets;

  return new Set([...first].filter((id) => rest.every((set) => set.has(id))));
};

const union = (sets: Set<string>[]): Set<string> => new Set(sets.flatMap((set) => [...set]));

type Context = { deps: SegmentDeps; now: Date; allPersonIds?: Promise<Set<string>> };

const everyone = (context: Context): Promise<Set<string>> => {
  context.allPersonIds ??= context.deps.findAllPersonIds().then((ids) => new Set(ids));

  return context.allPersonIds;
};

const evaluateRelated = async (condition: RelatedCondition, context: Context): Promise<Set<string>> => {
  const measure = condition.measure ?? { aggregate: 'COUNT' };
  const operator = condition.operator ?? 'GTE';
  const wholeDay = isWholeDay(condition.value ?? 1, context.now);
  const expected = toComparable(measure, condition.value ?? 1, context.now);

  const { values: grouped } = await context.deps.groupRelated({
    object: condition.object,
    relation: condition.relation,
    viewId: condition.viewId,
    filter: condition.filter ? resolveRelativeDates(condition.filter, context.now) : undefined,
    aggregateField: aggregateFieldName(measure),
  });

  // With via, the records were grouped per linked record, such as per
  // company; each person takes the value of their own linked record.
  const values = condition.via ? new Map<string, number>() : grouped;

  if (condition.via) {
    for (const [personId, linkedId] of await context.deps.findPersonLinks(condition.via)) {
      const value = grouped.get(linkedId);

      if (value !== undefined) {
        values.set(personId, value);
      }
    }
  }

  const matched = new Set(
    [...values]
      .filter(([, value]) => compare(wholeDay ? startOfDayInBelgium(new Date(value)).getTime() : value, operator, expected))
      .map(([id]) => id),
  );

  // People without any linked record count as 0 for a count or a sum, so
  // "no donations" or "fewer than 3 registrations" includes them.
  const zeroMatches = (measure.aggregate === 'COUNT' || measure.aggregate === 'SUM') && compare(0, operator, expected);

  if (zeroMatches) {
    for (const id of await everyone(context)) {
      if (!values.has(id)) {
        matched.add(id);
      }
    }
  }

  return matched;
};

const evaluateCondition = async (condition: Condition, context: Context): Promise<Set<string>> => {
  switch (condition.type) {
    case 'related':
      return evaluateRelated(condition, context);
    case 'property':
      return new Set(await context.deps.findPersonIds(resolveRelativeDates(condition.filter, context.now)));
    case 'list': {
      const members = new Set(await context.deps.findListMemberIds(condition.listId));

      if (condition.isMember ?? true) {
        return members;
      }

      return new Set([...(await everyone(context))].filter((id) => !members.has(id)));
    }
    case 'group':
      return evaluateGroup(condition.match, condition.conditions, context);
  }
};

const evaluateGroup = async (
  match: SegmentDefinition['match'],
  conditions: Condition[],
  context: Context,
): Promise<Set<string>> => {
  const sets: Set<string>[] = [];

  for (const condition of conditions) {
    sets.push(await evaluateCondition(condition, context));
  }

  return match === 'ANY' ? union(sets) : intersect(sets);
};

const readsOnlyPeople = (conditions: Condition[]): boolean =>
  conditions.every(({ type, ...rest }) =>
    type === 'group' ? readsOnlyPeople((rest as { conditions: Condition[] }).conditions) : type === 'property',
  );

// Donations and list memberships stay behind when a person goes to the trash.
const withoutTrashed = async (personIds: Set<string>, context: Context): Promise<Set<string>> => {
  if (context.allPersonIds) {
    return intersect([personIds, await context.allPersonIds]);
  }

  const ids = [...personIds];
  const existing = new Set<string>();

  for (let start = 0; start < ids.length; start += PEOPLE_PER_REQUEST) {
    const found = await context.deps.findPersonIds({ id: { in: ids.slice(start, start + PEOPLE_PER_REQUEST) } });

    found.forEach((id) => existing.add(id));
  }

  return intersect([personIds, existing]);
};

// The ids of the people who meet the definition.
export const evaluateDefinition = async (
  definition: SegmentDefinition,
  deps: SegmentDeps,
  now: Date = new Date(),
): Promise<Set<string>> => {
  const context: Context = { deps, now };
  const matched = await evaluateGroup(definition.match, definition.conditions, context);

  return readsOnlyPeople(definition.conditions) ? matched : withoutTrashed(matched, context);
};
