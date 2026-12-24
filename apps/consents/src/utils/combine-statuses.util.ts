import { type ConsentStatus } from 'src/types/consent-status';

// The status a person has for an email type. After merging two people or an
// import, someone can have several consents for it: a withdrawal on one of them
// always counts, and a request never takes away a grant.
export const combineStatuses = (statuses: Array<ConsentStatus | null>): ConsentStatus | null =>
  (['WITHDRAWN', 'GRANTED', 'PENDING'] as const).find((status) => statuses.includes(status)) ?? null;
