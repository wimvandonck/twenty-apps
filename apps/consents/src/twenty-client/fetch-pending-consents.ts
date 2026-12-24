import { REST_CONCURRENCY } from 'src/constants/hourly-run';
import { fetchLatestChange } from 'src/twenty-client/fetch-latest-change';
import { type PendingConsent } from 'src/types/pending-consent';
import { type RecordStore } from 'src/types/record-store';
import { mapWithConcurrency } from 'src/utils/map-with-concurrency.util';
import { personName } from 'src/utils/person-name.util';
import { toConsentRecord } from 'src/utils/to-consent-record.util';

// Pending consents whose confirmation mail has not gone out yet, newest
// first, so old requests that can no longer be sent never crowd out new ones.
export const fetchPendingConsents = async (store: RecordStore): Promise<PendingConsent[]> => {
  const consents = (
    await store.find(
      'consents',
      { status: 'PENDING', confirmationSentAt: null },
      { orderBy: { field: 'createdAt', direction: 'desc' }, limit: 100 },
    )
  ).map(toConsentRecord);

  // One call at a time per consent, so at most REST_CONCURRENCY calls run.
  return mapWithConcurrency(consents, REST_CONCURRENCY, async (consent) => {
    const latest = await fetchLatestChange(store, consent.id);
    const person = await store.findOne('people', consent.personId);
    const emailType = await store.findOne('emailTypes', consent.emailTypeId);
    const email = (person?.emails as { primaryEmail?: string } | undefined)?.primaryEmail;

    return {
      ...consent,
      submissionId: latest?.action === 'REQUESTED' ? (latest.submissionId ?? latest.id) : null,
      language: latest?.language ?? null,
      requestedAt: latest?.occurredAt ?? null,
      email: email && email !== '' ? email : null,
      firstName: personName(person).firstName,
      emailTypeName: typeof emailType?.name === 'string' ? emailType.name : '',
    };
  });
};
