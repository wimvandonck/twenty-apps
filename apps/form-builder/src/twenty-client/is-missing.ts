import { RestApiClientError } from 'twenty-client-sdk/rest';

// Twenty answers 400 or 404 for a record or an object that does not exist.
// Any other error says nothing about that.
export const isMissing = (error: unknown): boolean =>
  error instanceof RestApiClientError && (error.status === 404 || error.status === 400);
