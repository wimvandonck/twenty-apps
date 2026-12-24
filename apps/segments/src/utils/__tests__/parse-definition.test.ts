import { describe, expect, it } from 'vitest';

import { parseDefinition } from 'src/utils/parse-definition.util';
import { resolveRelativeDate } from 'src/utils/resolve-relative-dates.util';

describe('parseDefinition', () => {
  it('accepts a valid definition, also as text', () => {
    const definition = { match: 'ALL', conditions: [{ type: 'related', object: 'donations', relation: 'donor' }] };

    expect(parseDefinition(definition)).toEqual(definition);
    expect(parseDefinition(JSON.stringify(definition))).toEqual(definition);
  });

  it('explains what is missing', () => {
    expect(() => parseDefinition(null)).toThrow('Add a definition');
    expect(() => parseDefinition({ match: 'ALL', conditions: [] })).toThrow('at least one condition');
    expect(() => parseDefinition({ match: 'ALL', conditions: [{ type: 'property', filter: {} }] })).toThrow('needs a filter');
    expect(() => parseDefinition({ match: 'ALL', conditions: [{ type: 'related', object: 'donations' }] })).toThrow(
      'Condition 1',
    );
    expect(() =>
      parseDefinition({ match: 'ALL', conditions: [{ type: 'related', object: 'd', relation: 'p', operator: 'MORE' }] }),
    ).toThrow('unknown operator');
  });

  it('rejects names that are not plain field names', () => {
    const related = (extra: Record<string, unknown>) => ({
      match: 'ALL',
      conditions: [{ type: 'related', object: 'donations', relation: 'donor', ...extra }],
    });

    expect(() => parseDefinition(related({ relation: 'donor: { id: true } }]) { edges { node { id } } } #' }))).toThrow(
      'Condition 1',
    );
    expect(() => parseDefinition(related({ object: 'donations(first: 1) { id } x' }))).toThrow('Condition 1');
    expect(() => parseDefinition(related({ via: 'company { name } x' }))).toThrow('via');
    expect(() => parseDefinition(related({ measure: { aggregate: 'SUM', field: 'amount.amountMicros } people { id' } }))).toThrow(
      'field',
    );
    expect(() => parseDefinition(related({ measure: { aggregate: 'SUM', field: 'amount..amountMicros' } }))).toThrow('field');
    expect(
      parseDefinition(related({ via: 'company', relation: 'point_of_contact2', measure: { aggregate: 'SUM', field: 'amount.amountMicros' } })),
    ).toMatchObject({ match: 'ALL' });
  });
});

describe('resolveRelativeDate', () => {
  const now = new Date('2026-11-14T12:30:00Z');

  it('handles days, weeks, months and years', () => {
    expect(resolveRelativeDate('@today', now)).toBe('2026-11-14');
    expect(resolveRelativeDate('@today-7d', now)).toBe('2026-11-07');
    expect(resolveRelativeDate('@today-2w', now)).toBe('2026-10-31');
    expect(resolveRelativeDate('@today-12M', now)).toBe('2025-11-14');
    expect(resolveRelativeDate('@now+1y', now)).toBe('2027-11-14T12:30:00.000Z');
  });

  it('takes today from the date in Belgium', () => {
    expect(resolveRelativeDate('@today', new Date('2026-11-14T23:30:00Z'))).toBe('2026-11-15');
    expect(resolveRelativeDate('@today-1d', new Date('2026-06-30T22:30:00Z'))).toBe('2026-06-30');
    expect(resolveRelativeDate('@today', new Date('2026-11-14T22:30:00Z'))).toBe('2026-11-14');
  });

  it('stays in the month it lands in when that month is shorter', () => {
    expect(resolveRelativeDate('@today-1M', new Date('2026-03-31T12:00:00Z'))).toBe('2026-02-28');
    expect(resolveRelativeDate('@today+1M', new Date('2026-01-31T12:00:00Z'))).toBe('2026-02-28');
    expect(resolveRelativeDate('@today-1y', new Date('2028-02-29T12:00:00Z'))).toBe('2027-02-28');
    expect(resolveRelativeDate('@now-1M', new Date('2026-03-31T12:30:00Z'))).toBe('2026-02-28T12:30:00.000Z');
  });

  it('leaves other text alone', () => {
    expect(resolveRelativeDate('Brussel', now)).toBe('Brussel');
    expect(resolveRelativeDate('@tomorrow', now)).toBe('@tomorrow');
  });
});
