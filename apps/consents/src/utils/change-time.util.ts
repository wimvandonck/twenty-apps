import { type StoredRecord } from 'src/types/record-store';

// When a change counts: its own date, or for one added without a date the
// moment it was created.
export const changeTime = (change: StoredRecord): string => {
  const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null);

  return text(change.occurredAt) ?? text(change.createdAt) ?? '';
};

// Oldest first; changes of the same moment in the order they were created.
export const compareChanges = (a: StoredRecord, b: StoredRecord): number => {
  const [timeA, timeB] = [Date.parse(changeTime(a)) || 0, Date.parse(changeTime(b)) || 0];

  return timeA !== timeB ? timeA - timeB : String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''));
};
