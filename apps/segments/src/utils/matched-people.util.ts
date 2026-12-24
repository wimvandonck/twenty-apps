// Who matched last time, and the list they were kept in. Matches of another
// list say nothing about who was taken off this one by hand.
export type MatchedPeople = { listId: string | null; personIds: string[] };

const toIds = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

// Older versions stored only the ids; which list those belong to is unknown.
export const readMatchedPeople = (stored: unknown): MatchedPeople => {
  if (Array.isArray(stored) || !stored || typeof stored !== 'object') {
    return { listId: null, personIds: toIds(stored) };
  }

  const { listId, personIds } = stored as { listId?: unknown; personIds?: unknown };

  return { listId: typeof listId === 'string' ? listId : null, personIds: toIds(personIds) };
};

export const belongsToOtherList = (matched: MatchedPeople, listId: string | null): boolean =>
  matched.listId !== null && matched.listId !== listId;
