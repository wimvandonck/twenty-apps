import { RestApiClient } from 'twenty-client-sdk/rest';
import { defineLogicFunction } from 'twenty-sdk/define';
import { Response, type RoutePayload } from 'twenty-sdk/logic-function';

import { RENDER_FORM_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER } from 'src/constants/universal-identifiers';
import { createPatientReader } from 'src/twenty-client/create-patient-reader';
import { createRelationRecordLoader } from 'src/twenty-client/create-relation-record-loader';
import { fetchEmailTypes } from 'src/twenty-client/fetch-email-types';
import { fetchLists } from 'src/twenty-client/fetch-lists';
import { fetchPublishedForm } from 'src/twenty-client/fetch-published-form';
import { describeError } from 'src/utils/describe-error.util';
import { escapeHtml } from 'src/utils/escape-html.util';
import { getPublicFormMessages } from 'src/utils/get-public-form-messages.util';
import { loadCurrentDefinition } from 'src/utils/load-current-definition.util';
import { loadPickerChoices } from 'src/utils/load-picker-choices.util';
import { loadRelationOptions } from 'src/utils/load-relation-options.util';
import { renderFormHtml } from 'src/utils/render-form-html.util';
import { renderPageHtml } from 'src/utils/render-page-html.util';

const HTML_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };

// The function may run for 10 seconds; the answer goes out before that.
const PATIENCE_MS = 5_000;

const handler = async (event: RoutePayload) => {
  // ?lang=nl-NL forces a language; otherwise the browser's is used.
  const { locale, messages } = getPublicFormMessages(
    event.queryStringParameters?.lang,
    event.headers?.['accept-language'],
  );
  const messagePage = (status: number, text: string) =>
    new Response(
      renderPageHtml(
        messages.unavailableTitle,
        `<h1>${escapeHtml(messages.unavailableTitle)}</h1><p>${escapeHtml(text)}</p>`,
        locale,
      ),
      { status, headers: HTML_HEADERS },
    );

  try {
    const reader = createPatientReader(new RestApiClient(), { stopWaitingAt: Date.now() + PATIENCE_MS });
    const loader = createRelationRecordLoader(reader);
    const published = await fetchPublishedForm(reader, event.pathParameters?.formId);

    if (published === null) {
      return messagePage(404, messages.unavailableText);
    }

    const [definition, pickerChoices] = await Promise.all([
      loadRelationOptions(published, loader),
      loadPickerChoices(published, loader),
    ]);
    const current = await loadCurrentDefinition(definition, {
      lists: () => fetchLists(reader),
      emailTypes: () => fetchEmailTypes(reader),
    });

    return new Response(renderFormHtml(current, messages, locale, pickerChoices), { status: 200, headers: HTML_HEADERS });
  } catch (error) {
    // Twenty is busy or down, which passes.
    console.error(`Showing the form failed: ${describeError(error)}`);

    return messagePage(503, messages.genericError);
  }
};

export default defineLogicFunction({
  universalIdentifier: RENDER_FORM_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER,
  name: 'render-form',
  description: 'Serves the public HTML page of a published form',
  timeoutSeconds: 10,
  handler,
  httpRouteTriggerSettings: {
    path: '/forms/:formId',
    httpMethod: 'GET',
    isAuthRequired: false,
    forwardedRequestHeaders: ['accept-language'],
  },
});
