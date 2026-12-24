import { normalizeEmail } from 'src/utils/normalize-email.util';

type PersonRow = { id: string; emails?: unknown };

// A like filter treats % and _ as wildcards and \ as their escape.
export const escapeLike = (value: string): string => value.replace(/[\\%_]/g, (character) => `\\${character}`);

// The people whose primary email is exactly this one, ignoring case.
export const pickPeopleByEmail = (rows: PersonRow[], email: string): string[] => {
  const wanted = normalizeEmail(email);

  return rows
    .filter(
      (row) => normalizeEmail(String((row.emails as { primaryEmail?: unknown } | undefined)?.primaryEmail ?? '')) === wanted,
    )
    .map((row) => row.id);
};
