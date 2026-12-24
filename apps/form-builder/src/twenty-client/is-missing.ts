import { RestApiClientError } from 'twenty-client-sdk/rest';

// Twenty answers 400 or 404 for a record or an object that does not exist.
// Any other error says nothing about that.
export const isMissing = (error: unknown): boolean =>
  error instanceof RestApiClientError && (error.status === 404 || error.status === 400);

// Whether the workspace has no such object, as without the Consents app. Twenty
// also answers 400 for other errors, which must not make a consent box disappear.
export const isMissingObject = (error: unknown): boolean =>
  isMissing(error) && /not found/i.test(JSON.stringify((error as RestApiClientError).body ?? ''));
