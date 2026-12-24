import { type StoredRecord } from 'src/types/record-store';

// When a change counts: its own date, or the moment it was created when it has
// no date or one in the future. A future date would outweigh every later
// withdrawal until then.
export const changeTime = (change: StoredRecord): string => {
  const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);

  const [occurredAt, createdAt] = [text(change.occurredAt), text(change.createdAt)];

  if (occurredAt && createdAt) {
    return Date.parse(occurredAt) > Date.parse(createdAt) ? createdAt : occurredAt;
  }

  return occurredAt ?? createdAt ?? '';
};

// Oldest first; changes of the same moment in the order they were created.
export const compareChanges = (a: StoredRecord, b: StoredRecord): number => {
  const [timeA, timeB] = [Date.parse(changeTime(a)) || 0, Date.parse(changeTime(b)) || 0];

  return timeA !== timeB ? timeA - timeB : String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
};
