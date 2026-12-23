import { createConsentChange } from 'src/twenty-client/create-consent-change';
import { fetchLatestDecidingChange } from 'src/twenty-client/fetch-latest-deciding-change';
import { fetchSubmissionConsents } from 'src/twenty-client/fetch-submission-consents';
import { type AppConfig } from 'src/types/app-config';
import { type ConsentRecord } from 'src/types/consent-record';
import { type RecordStore } from 'src/types/record-store';
import { type RequestContext } from 'src/types/request-context';
import { compareChanges } from 'src/utils/change-time.util';
import { reconcileConsent } from 'src/utils/reconcile-consent.util';
import { verifyToken } from 'src/utils/verify-token.util';

export type ConfirmResult = { ok: true; personId: string; emailTypeNames: string[] } | { ok: false };

// What a submission's link can still do for one of its consents. It confirms
// only a request that nothing has decided since: after a confirmation, grant
// or withdrawal the link is used up, so an old link never confirms a request
// someone else makes later. 'confirmed' is a second click on the same link.
const linkStateFor = async (
  store: RecordStore,
  consent: ConsentRecord,
  submissionId: string,
): Promise<'open' | 'confirmed' | 'used'> => {
  const [deciding, requests] = await Promise.all([
    fetchLatestDecidingChange(store, consent.id),
    store.find(
      'consentChanges',
      { consentId: consent.id, submissionId, action: 'REQUESTED' },
      { orderBy: { field: 'occurredAt', direction: 'desc' }, limit: 1 },
    ),
  ]);
  // A request recorded without a submission is confirmed by its own id.
  const single = requests.length === 0 ? await store.findOne('consentChanges', submissionId) : null;
  const request = requests[0] ?? (single?.action === 'REQUESTED' && single.consentId === consent.id ? single : null);

  if (consent.status === 'PENDING' && request && (!deciding || compareChanges(request, deciding) > 0)) {
    return 'open';
  }

  // Any link of a request on a consent that is granted now shows the confirmed page.
  return consent.status === 'GRANTED' && (request || (deciding?.action === 'CONFIRMED' && deciding.submissionId === submissionId))
    ? 'confirmed'
    : 'used';
};

// Confirms the consents of a submission that still wait for it. A second
// click confirms nothing new and shows the same result; a link that confirms
// nothing and has confirmed nothing that still stands no longer works.
export const confirmSubmission = async (
  store: RecordStore,
  config: AppConfig,
  token: string,
  context: RequestContext,
  now: number = Date.now(),
): Promise<ConfirmResult> => {
  const payload = verifyToken(token, config.signingSecret, now);

  if (payload?.kind !== 'confirm') {
    return { ok: false };
  }

  const consents = await fetchSubmissionConsents(store, payload.submissionId);
  const confirmed: ConsentRecord[] = [];

  for (const consent of consents) {
    const state = await linkStateFor(store, consent, payload.submissionId);

    if (state === 'open') {
      await createConsentChange(store, consent.id, {
        action: 'CONFIRMED',
        source: 'FORM',
        occurredAt: new Date(now).toISOString(),
        submissionId: payload.submissionId,
        ...context,
      });
      await reconcileConsent(store, config, consent.id, now);
    }

    if (state !== 'used') {
      confirmed.push(consent);
    }
  }

  if (confirmed.length === 0) {
    return { ok: false };
  }

  const emailTypes = await Promise.all(confirmed.map((consent) => store.findOne('emailTypes', consent.emailTypeId)));

  return {
    ok: true,
    personId: confirmed[0].personId,
    emailTypeNames: emailTypes.map((type) => (typeof type?.name === 'string' ? type.name : '')).filter(Boolean),
  };
};
