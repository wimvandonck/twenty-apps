import { type PublicMessages } from 'src/types/public-messages';
import { escapeHtml } from 'src/utils/escape-html.util';
import { renderPageHtml } from 'src/utils/render-page-html.util';

export const renderTemporaryErrorHtml = (messages: PublicMessages, locale: string): string =>
  renderPageHtml(
    messages.temporaryTitle,
    `<h1>${escapeHtml(messages.temporaryTitle)}</h1><p>${escapeHtml(messages.temporaryText)}</p>`,
    locale,
  );
