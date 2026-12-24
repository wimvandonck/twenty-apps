import { type PublicMessages } from 'src/types/public-messages';
import { htmlResponse } from 'src/utils/html-response.util';
import { renderTemporaryErrorHtml } from 'src/utils/render-temporary-error-html.util';

// Runs a public page. When Twenty cannot be reached or anything else fails,
// the visitor gets a page asking to try again later, without the details.
export const respondOrTemporaryError = async <T>(
  messages: PublicMessages,
  locale: string,
  respond: () => Promise<T>,
): Promise<T | ReturnType<typeof htmlResponse>> => {
  try {
    return await respond();
  } catch (error) {
    console.error('Consents public page failed:', error instanceof Error ? error.message : error);

    return htmlResponse(503, renderTemporaryErrorHtml(messages, locale));
  }
};
