import { randomUUID } from 'node:crypto';

import { createConsentChange } from 'src/twenty-client/create-consent-change';
import { fetchChanges } from 'src/twenty-client/fetch-changes';
import { findOrCreateConsents } from 'src/twenty-client/find-or-create-consents';
import { updateConsent } from 'src/twenty-client/update-consent';
import { type AppConfig } from 'src/types/app-config';
import { type ChangeRequest } from 'src/types/change-request';
import { type ConsentChangeInput } from 'src/types/consent-change-input';
import { type ConsentRecord } from 'src/types/consent-record';
import { type ConsentStatus } from 'src/types/consent-status';
import { type RecordStore } from 'src/types/record-store';
import { type RequestContext } from 'src/types/request-context';
import { type SendResult } from 'src/types/send-result';
import { applyStatus } from 'src/utils/apply-status.util';
import { buildConfirmationUrl } from 'src/utils/build-confirmation-url.util';
import { combineStatuses } from 'src/utils/combine-statuses.util';
import { decidedAt } from 'src/utils/decided-at.util';
import { deriveStatus } from 'src/utils/derive-status.util';
import { getPublicMessages } from 'src/utils/get-public-messages.util';
import { handleStatusEdit } from 'src/utils/handle-status-edit.util';
import { isConfirmationRecent } from 'src/utils/is-confirmation-recent.util';
import { sendConfirmation } from 'src/utils/send-confirmation.util';

export type RecordChangesResult = {
  consents: Array<{ emailTypeId: string; status: ConsentStatus | null }>;
  // The confirmation mail, or null when nothing waits for confirmation.
  confirmation: SendResult | null;
};

const RESULT = { CONFIRMED: 'GRANTED', GRANTED: 'GRANTED', WITHDRAWN: 'WITHDRAWN' } as const;

// The consent a request is recorded on: one that is granted when the person's
// consent stands, otherwise one that already waits, so it keeps its link.
const consentToRequestOn = (consents: [ConsentRecord, ...ConsentRecord[]]): ConsentRecord => {
  const isGranted = combineStatuses(consents.map(({ status }) => status)) === 'GRANTED';

  return (
    (isGranted
      ? consents.find(({ status }) => status === 'GRANTED')
      : (consents.find(({ status }) => status === 'PENDING') ?? consents.find(({ status }) => status !== 'GRANTED'))) ?? consents[0]
  );
};

// Records the changes of one request: each becomes a change on the person's
// consent for that email type, and the consent takes the status its history
// leads to. When a person has several consents for one type, a decision goes on
// all of them. Requests share one submission, confirmed by one mail. A consent
// that got its confirmation link moments ago keeps it and gets no new mail,
// so repeating a public form cannot flood someone's mailbox.
export const recordChanges = async (
  store: RecordStore,
  config: AppConfig,
  request: ChangeRequest,
  context: RequestContext,
  now: number = Date.now(),
): Promise<RecordChangesResult> => {
  const submissionId = randomUUID();
  const nowIso = new Date(now).toISOString();
  const confirmationUrl = buildConfirmationUrl(config.publicBaseUrl, submissionId, config.signingSecret, now);
  const consents: RecordChangesResult['consents'] = [];
  let needsConfirmation = false;
  let recentlySent = false;

  const record = async (consent: ConsentRecord, input: ConsentChangeInput) => {
    await createConsentChange(store, consent.id, {
      ...input,
      occurredAt: input.occurredAt ?? nowIso,
      ...(input.action === 'REQUESTED' ? { submissionId } : {}),
      ...(context.ipAddress ? { ipAddress: context.ipAddress } : {}),
      ...(context.userAgent ? { userAgent: context.userAgent } : {}),
    });

    const changes = await fetchChanges(store, consent.id);
    const status = deriveStatus(changes.map((entry) => entry.action));
    const keepsLink = status === 'PENDING' && isConfirmationRecent(consent, config, now);

    await updateConsent(
      store,
      consent.id,
      applyStatus(consent, status, decidedAt(changes, now), keepsLink ? consent.confirmationUrl : confirmationUrl),
    );

    return { status, keepsLink };
  };

  for (const change of request.changes) {
    const { emailTypeId, ...input } = change;
    const { action } = input;
    const all = await findOrCreateConsents(store, request.personId, emailTypeId);
    const withdrawn = all.filter((consent) => consent.status === 'WITHDRAWN');

    // A withdrawal set by hand may not be in the history yet. Without it a
    // request, which anyone can send, would bring an older grant back.
    for (const consent of withdrawn) {
      await handleStatusEdit(store, config, consent.id, now);
    }

    const target = action === 'REQUESTED' ? consentToRequestOn(all) : all[0];

    for (const other of all.filter(({ id }) => id !== target.id)) {
      if (action !== 'REQUESTED') {
        if (other.status !== RESULT[action]) {
          await record(other, input);
        }
      } else if (withdrawn.length > 0 && other.status === 'GRANTED') {
        // The request makes the withdrawn consent pending. This grant must not
        // count again because of that.
        await createConsentChange(store, other.id, {
          action: 'WITHDRAWN',
          source: input.source,
          occurredAt: nowIso,
          note: 'Withdrawn on another consent of the same person',
        });
        await updateConsent(store, other.id, { status: 'WITHDRAWN', withdrawnAt: withdrawn[0].withdrawnAt ?? nowIso });
      }
    }

    const { status, keepsLink } = await record(target, input);

    consents.push({ emailTypeId, status });

    if (action === 'REQUESTED' && status === 'PENDING') {
      needsConfirmation ||= !keepsLink;
      recentlySent ||= keepsLink;
    }
  }

  const language = request.changes.find((change) => change.language)?.language;
  const confirmation = needsConfirmation
    ? await sendConfirmation(
        store,
        config,
        { personId: request.personId, submissionId, locale: getPublicMessages(language, undefined).locale },
        now,
      )
    : recentlySent
      ? { sent: false as const, retry: false, reason: 'recently-sent' }
      : null;

  return { consents, confirmation };
};
