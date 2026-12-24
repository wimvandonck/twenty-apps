import { createConsentChange } from 'src/twenty-client/create-consent-change';
import { fetchChanges } from 'src/twenty-client/fetch-changes';
import { updateConsent } from 'src/twenty-client/update-consent';
import { type AppConfig } from 'src/types/app-config';
import { type RecordStore } from 'src/types/record-store';
import { deriveStatus } from 'src/utils/derive-status.util';
import { reconcileConsent } from 'src/utils/reconcile-consent.util';
import { toConsentRecord } from 'src/utils/to-consent-record.util';

// Reacts to a status that does not match the history: someone edited it in
// Twenty. Granted and withdrawn are logged as a manual change; anything else
// (pending, empty) cannot be proven and is put back.
//
// The edit from the event guards against events handled late: an edit the
// record no longer shows, or one older than the latest change, is the app's
// own write in progress or already superseded.
export const handleStatusEdit = async (
  store: RecordStore,
  config: AppConfig,
  consentId: string,
  now: number,
  edit?: { status: string | null; updatedAt: string | null },
): Promise<void> => {
  const record = await store.findOne('consents', consentId);

  if (!record) {
    return;
  }

  const consent = toConsentRecord(record);
  const changes = await fetchChanges(store, consentId);
  const derived = deriveStatus(changes.map((change) => change.action));
  const latestCreatedAt = changes[changes.length - 1]?.createdAt ?? null;

  if (edit && ((edit.status ?? null) !== consent.status || (edit.updatedAt && latestCreatedAt && latestCreatedAt > edit.updatedAt))) {
    return;
  }

  if (consent.status === derived) {
    return;
  }

  if (consent.status === 'GRANTED' || consent.status === 'WITHDRAWN') {
    const isGranted = consent.status === 'GRANTED';
    const filledIn = Date.parse((isGranted ? consent.grantedAt : consent.withdrawnAt) ?? '');
    // An imported consent brings its own date, which is part of the proof. With
    // a history, a date on the consent belongs to an earlier change.
    const hasOwnDate = changes.length === 0 && filledIn <= now;
    const occurredAt = new Date(hasOwnDate ? filledIn : now).toISOString();

    // The change goes last: once it exists a second try has nothing left to do.
    await updateConsent(store, consentId, { [isGranted ? 'grantedAt' : 'withdrawnAt']: occurredAt, confirmationUrl: null });
    await createConsentChange(store, consentId, {
      action: consent.status,
      source: 'MANUAL',
      occurredAt,
      note: 'Status changed in Twenty',
    });

    return;
  }

  await updateConsent(store, consentId, { status: derived });
  await reconcileConsent(store, config, consentId, now);
};
