import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineLogicFunction } from 'twenty-sdk/define';
import { kv, Response, type RoutePayload } from 'twenty-sdk/logic-function';

import { HONEYPOT_FIELD_NAME } from 'src/constants/honeypot-field-name';
import { createCheckoutApi } from 'src/twenty-client/create-checkout-api';
import { createConsentApi } from 'src/twenty-client/create-consent-api';
import { createPatientReader, type Reader } from 'src/twenty-client/create-patient-reader';
import { createPatientRecordApi, patiently } from 'src/twenty-client/create-patient-record-api';
import { createRecordApi } from 'src/twenty-client/create-record-api';
import { createRecordByIdLoader } from 'src/twenty-client/create-record-by-id-loader';
import { createRelationRecordLoader } from 'src/twenty-client/create-relation-record-loader';
import { fetchEmailTypes } from 'src/twenty-client/fetch-email-types';
import { fetchLists } from 'src/twenty-client/fetch-lists';
import { fetchPublishedForm } from 'src/twenty-client/fetch-published-form';
import { type FormDefinition } from 'src/types/form-definition';
import { type SubmissionOptIns, type SubmissionValues } from 'src/types/submission-values';
import { addChosenRelations } from 'src/utils/add-chosen-relations.util';
import { countAccepted, countAttempt } from 'src/utils/count-submission.util';
import { describeError } from 'src/utils/describe-error.util';
import { getPublicFormMessages } from 'src/utils/get-public-form-messages.util';
import { loadCurrentDefinition } from 'src/utils/load-current-definition.util';
import { loadPickerChoices } from 'src/utils/load-picker-choices.util';
import { loadRelationOptions } from 'src/utils/load-relation-options.util';
import { processSubmission } from 'src/utils/process-submission.util';
import { startOnlinePayment } from 'src/utils/start-online-payment.util';
import { toPublicFormLocale } from 'src/utils/to-public-form-locale.util';
import { withTimeout } from 'src/utils/with-timeout.util';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

// The function may run for 60 seconds; the visitor gets an answer before that.
const ANSWER_WITHIN_MS = 52_000;
// Leaves time to undo the submission.
const CONSENT_WITHIN_MS = 45_000;

// The form as it is now, with everything a submission is checked against.
const loadForm = async (reader: Reader, published: FormDefinition) => {
  const loader = createRelationRecordLoader(reader);
  // A relation is checked against the records that exist now, and prices come
  // from the records in Twenty, never from the browser.
  const [withOptions, pickerChoices] = await Promise.all([
    loadRelationOptions(published, loader),
    loadPickerChoices(published, loader),
  ]);
  // A hidden relation may be fixed to any record that exists; a visible one only takes listed choices.
  const definition = await loadCurrentDefinition(await addChosenRelations(withOptions, createRecordByIdLoader(reader)), {
    lists: () => fetchLists(reader),
    emailTypes: () => fetchEmailTypes(reader),
  });

  return { definition, pickerChoices };
};

const handler = async (event: RoutePayload) => {
  const client = new RestApiClient();
  const startedAt = Date.now();
  // A large order can reach Twenty's limit on requests: wait for it, and keep
  // time for the Consents app, which waits up to 15 seconds itself, and to undo.
  const patience = { stopWaitingAt: startedAt + 30_000 };
  const reader = createPatientReader(client, patience);
  const api = createPatientRecordApi(createRecordApi(client), patience);
  const undoApi = createPatientRecordApi(createRecordApi(client), { stopWaitingAt: startedAt + 55_000 });
  const body = (event.body ?? {}) as {
    values?: unknown;
    lists?: unknown;
    consents?: unknown;
    picks?: unknown;
    language?: unknown;
  } & Record<string, unknown>;
  const trap = body[HONEYPOT_FIELD_NAME];

  // Bots fill the hidden input; pretend it worked, read and write nothing.
  if (typeof trap === 'string' && trap !== '') {
    return json(200, { ok: true });
  }

  // Kept with a consent and passed to the checkout, so only a language the form exists in.
  const language = toPublicFormLocale(body.language);
  const { messages } = getPublicFormMessages(language, event.headers?.['accept-language']);
  const formId = event.pathParameters?.formId;
  const busy = (error: unknown) => {
    console.error(`Reading the form failed: ${describeError(error)}`);

    return json(503, { ok: false, errors: [messages.genericError] });
  };
  let published: FormDefinition | null;

  try {
    published = await fetchPublishedForm(reader, formId);
  } catch (error) {
    return busy(error);
  }

  if (published === null) {
    return json(404, { ok: false, errors: [messages.unavailableText] });
  }

  const ipAddress = event.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || undefined;

  if (!(await countAttempt(kv, formId ?? '', ipAddress))) {
    return json(429, { ok: false, errors: [messages.tooManySubmissions] });
  }

  let form: Awaited<ReturnType<typeof loadForm>>;

  try {
    form = await loadForm(reader, published);
  } catch (error) {
    return busy(error);
  }

  const { definition, pickerChoices } = form;

  const values = (
    typeof body.values === 'object' && body.values !== null ? body.values : {}
  ) as SubmissionValues;
  const optIns = (typeof body.lists === 'object' && body.lists !== null ? body.lists : {}) as SubmissionOptIns;
  const consents = (
    typeof body.consents === 'object' && body.consents !== null ? body.consents : {}
  ) as SubmissionOptIns;
  const userAgent = event.headers?.['user-agent']?.slice(0, 500);
  const recordConsent = patiently(createConsentApi(client).record, { ...patience, statuses: [429, 503] });
  const result = await processSubmission(definition, values, api, messages, optIns, {
    consentApi: {
      record: (request) =>
        withTimeout(recordConsent(request), startedAt + CONSENT_WITHIN_MS - Date.now(), 'The Consents app took too long'),
    },
    undoApi,
    pickerChoices,
    picks: (typeof body.picks === 'object' && body.picks !== null ? body.picks : {}) as Record<string, Record<string, unknown>>,
    consents,
    language,
    visitor: { ...(ipAddress ? { ipAddress } : {}), ...(userAgent ? { userAgent } : {}) },
  });

  // Mistakes don't count, unless records were written before they came out.
  if (result.ok || result.status !== 422 || result.hasWritten) {
    await countAccepted(kv, formId ?? '');
  }

  if (!result.ok) {
    return json(result.status, { ok: false, errors: result.errors });
  }

  const redirectUrl = await startOnlinePayment(createCheckoutApi(client), definition.payment, result, language, startedAt + ANSWER_WITHIN_MS - Date.now());

  if (redirectUrl) {
    return json(200, { ok: true, redirectUrl });
  }

  // The payment is saved as open; the visitor should know it still has to be paid.
  return json(200, definition.payment?.checkout === 'STRIPE' && result.paymentId ? { ok: true, notice: messages.paymentNotStarted } : { ok: true });
};

export default defineLogicFunction({
  universalIdentifier: '5c4351a6-098d-4aed-a04d-a0be67e0ee78',
  name: 'submit-form',
  description: 'Receives a public form submission and writes its records',
  timeoutSeconds: 60,
  handler,
  httpRouteTriggerSettings: {
    path: '/forms/:formId',
    httpMethod: 'POST',
    isAuthRequired: false,
    forwardedRequestHeaders: ['accept-language', 'user-agent', 'x-forwarded-for'],
  },
});
