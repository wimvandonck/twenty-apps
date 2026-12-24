// Whether Twenty refused a request because the workspace sent too many in
// the past minute. GraphQL reports it as an error message, REST as a status.
export const isRateLimited = (error: unknown): boolean =>
  (error as { status?: unknown } | null | undefined)?.status === 429 ||
  (error instanceof Error && /rate limit exceeded|limit reached/i.test(error.message));

// Whether the same request can succeed a little later.
export const isTransientError = (error: unknown): boolean => {
  const status = (error as { status?: unknown } | null | undefined)?.status;

  return (
    isRateLimited(error) ||
    (typeof status === 'number' ? status >= 500 : error instanceof TypeError && /fetch|network|terminated/i.test(error.message))
  );
};
