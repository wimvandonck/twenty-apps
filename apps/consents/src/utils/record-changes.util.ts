import { randomUUID } from 'node:crypto';

import { createConsentChange } from 'src/twenty-client/create-consent-change';
import { fetchChanges } from 'src/twenty-client/fetch-changes';
import { findOrCreateConsent } from 'src/twenty-client/find-or-create-consent';
import { updateConsent } from 'src/twenty-client/update-consent';
import { type AppConfig } from 'src/types/app-config';
import { type ChangeRequest } from 'src/types/change-request';
import { type ConsentStatus } from 'src/types/consent-status';
import { type RecordStore } from 'src/types/record-store';
import { type RequestContext } from 'src/types/request-context';
import { type SendResult } from 'src/types/send-result';
import { applyStatus } from 'src/utils/apply-status.util';
import { buildConfirmationUrl } from 'src/utils/build-confirmation-url.util';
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

// Records the changes of one request: each becomes a change on the person's
// consent for that email type, and the consent takes the status its history
// leads to. Requests share one submission, confirmed by one mail. A consent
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

  for (const change of request.changes) {
    const { emailTypeId, ...input } = change;
    const consent = await findOrCreateConsent(store, request.personId, emailTypeId);

    // A withdrawal set by hand may not be in the history yet. Without it a
    // request, which anyone can send, would bring an older grant back.
    if (consent.status === 'WITHDRAWN') {
      await handleStatusEdit(store, config, consent.id, now);
    }

    await createConsentChange(store, consent.id, {
      ...input,
      occurredAt: input.occurredAt ?? nowIso,
      ...(input.action === 'REQUESTED' ? { submissionId } : {}),
      ...(context.ipAddress ? { ipAddress: context.ipAddress } : {}),
      ...(context.userAgent ? { userAgent: context.userAgent } : {}),
    });

    const status = deriveStatus((await fetchChanges(store, consent.id)).map((entry) => entry.action));
    const keepsLink = status === 'PENDING' && isConfirmationRecent(consent, config, now);

    await updateConsent(
      store,
      consent.id,
      applyStatus(consent, status, nowIso, keepsLink ? consent.confirmationUrl : confirmationUrl),
    );
    consents.push({ emailTypeId, status });

    if (input.action === 'REQUESTED' && status === 'PENDING') {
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
