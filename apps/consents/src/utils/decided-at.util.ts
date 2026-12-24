import { type ChangeSummary } from 'src/twenty-client/fetch-changes';

// When the latest grant, confirmation or withdrawal in a history was made.
export const decidedAt = (changes: ChangeSummary[], now: number): string => {
  const time = Date.parse([...changes].reverse().find((change) => change.action !== 'REQUESTED')?.at ?? '');

  return new Date(Number.isNaN(time) ? now : Math.min(time, now)).toISOString();
};
