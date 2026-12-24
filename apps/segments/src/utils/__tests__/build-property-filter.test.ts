import { describe, expect, it } from 'vitest';

import { buildPropertyFilter, operatorsFor } from 'src/utils/build-property-filter.util';
import { measurableFields, personLinks } from 'src/utils/person-links.util';
import { type EditorObject } from 'src/types/editor-metadata';

describe('buildPropertyFilter', () => {
  it('searches text and composite fields case-insensitively', () => {
    expect(buildPropertyFilter('jobTitle', 'TEXT', 'CONTAINS', 'volunteer')).toEqual({ jobTitle: { ilike: '%volunteer%' } });
    expect(buildPropertyFilter('emails', 'EMAILS', 'IS', 'an@example.org')).toEqual({
      emails: { primaryEmail: { ilike: 'an@example.org' } },
    });
    expect(buildPropertyFilter('address', 'ADDRESS', 'CONTAINS', 'Brussel')).toEqual({
      address: { addressCity: { ilike: '%Brussel%' } },
    });
  });

  it('types numbers, booleans and choices', () => {
    expect(buildPropertyFilter('age', 'NUMBER', 'GTE', '30')).toEqual({ age: { gte: 30 } });
    expect(buildPropertyFilter('isVip', 'BOOLEAN', 'IS', 'false')).toEqual({ isVip: { eq: false } });
    expect(buildPropertyFilter('stage', 'SELECT', 'IS_NOT', 'LEAD')).toEqual({ stage: { neq: 'LEAD' } });
    expect(buildPropertyFilter('tags', 'MULTI_SELECT', 'CONTAINS', 'VIP')).toEqual({ tags: { containsAny: ['VIP'] } });
  });

  it('takes a percent sign or underscore as itself, and a decimal comma as a number', () => {
    expect(buildPropertyFilter('note', 'TEXT', 'CONTAINS', '50%_\\')).toEqual({ note: { ilike: '%50\\%\\_\\\\%' } });
    expect(buildPropertyFilter('score', 'NUMBER', 'LTE', '7,5')).toEqual({ score: { lte: 7.5 } });
    expect(buildPropertyFilter('score', 'NUMBER', 'GTE', '1,250')).toEqual({});
    expect(buildPropertyFilter('score', 'NUMBER', 'IS_NOT', '12a')).toEqual({});
  });

  it('includes the day itself in "on or before", also in a field with a time', () => {
    expect(buildPropertyFilter('lastSeen', 'DATE_TIME', 'LTE', '2026-01-31')).toEqual({ lastSeen: { lt: '2026-02-01' } });
    expect(buildPropertyFilter('lastSeen', 'DATE_TIME', 'LTE', '@today-12M')).toEqual({ lastSeen: { lt: '@today-12M+1d' } });
    expect(buildPropertyFilter('lastSeen', 'DATE_TIME', 'LTE', '@now-7d')).toEqual({ lastSeen: { lte: '@now-7d' } });
    expect(buildPropertyFilter('birthday', 'DATE', 'LTE', '2026-01-31')).toEqual({ birthday: { lte: '2026-01-31' } });
  });

  it('tests for empty values', () => {
    expect(buildPropertyFilter('phones', 'PHONES', 'IS_EMPTY', '')).toEqual({ phones: { primaryPhoneNumber: { is: 'NULL' } } });
    expect(buildPropertyFilter('birthday', 'DATE', 'IS_NOT_EMPTY', '')).toEqual({ birthday: { is: 'NOT_NULL' } });
  });

  it('offers operators that fit the field', () => {
    expect(operatorsFor('BOOLEAN')).toEqual(['IS']);
    expect(operatorsFor('RICH_TEXT')).toEqual([]);
  });
});

const field = (name: string, type: string, relationTarget: string | null = null) => ({
  name,
  label: name,
  type,
  options: null,
  relationTarget,
});
const object = (nameSingular: string, labelPlural: string, fields: ReturnType<typeof field>[]): EditorObject => ({
  id: nameSingular,
  nameSingular,
  namePlural: `${nameSingular}s`,
  labelSingular: nameSingular,
  labelPlural,
  fields,
});

describe('personLinks', () => {
  it('finds every field that points at a person, then links through the person', () => {
    const links = personLinks([
      object('person', 'People', [field('company', 'RELATION', 'company')]),
      object('company', 'Companies', [field('accountOwner', 'RELATION', 'workspaceMember')]),
      object('donation', 'Donations', [
        field('donor', 'RELATION', 'person'),
        field('company', 'RELATION', 'company'),
        field('campaign', 'RELATION', 'campaign'),
      ]),
      object('opportunity', 'Opportunities', [field('company', 'RELATION', 'company')]),
      object('registration', 'Registrations', [field('attendee', 'RELATION', 'person'), field('bookedBy', 'RELATION', 'person')]),
    ]);

    expect(links.map((link) => `${link.via ? `${link.via.name}>` : ''}${link.object.nameSingular}.${link.relation.name}`)).toEqual([
      'donation.donor',
      'registration.attendee',
      'registration.bookedBy',
      'company>donation.company',
      'company>opportunity.company',
    ]);
  });
});

describe('measurableFields', () => {
  const donation = object('donation', 'Donations', [
    field('amount', 'CURRENCY'),
    field('receivedOn', 'DATE'),
    field('note', 'TEXT'),
  ]);

  it('sums amounts and numbers, and compares dates only for highest and lowest', () => {
    expect(measurableFields(donation, 'SUM').map((f) => f.path)).toEqual(['amount.amountMicros']);
    expect(measurableFields(donation, 'MAX').map((f) => f.path)).toEqual(['amount.amountMicros', 'receivedOn']);
  });
});
