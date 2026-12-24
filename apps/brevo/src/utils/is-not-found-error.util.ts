import { RestApiClientError } from 'twenty-client-sdk/rest';

// Whether Twenty answered that the record does not exist. Some versions say
// so with status 400 and "not found" in the response. Anything else, such as
// a rate limit or a server error, is a failure and not a missing record.
export const isNotFoundError = (error: unknown): boolean =>
  error instanceof RestApiClientError &&
  (error.status === 404 || (error.status === 400 && /not found/i.test(JSON.stringify(error.body ?? ''))));
