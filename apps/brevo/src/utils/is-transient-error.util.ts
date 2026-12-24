const statusOf = (error: unknown): number | null => {
  const status = (error as { status?: unknown } | null | undefined)?.status;

  return typeof status === 'number' ? status : null;
};

export const isRateLimited = (error: unknown): boolean => statusOf(error) === 429;

// Whether the same call can succeed a little later: a rate limit, a server
// error or a lost connection, in Twenty or in Brevo.
export const isTransientError = (error: unknown): boolean => {
  const status = statusOf(error);

  return status !== null
    ? status === 429 || status >= 500
    : error instanceof TypeError && /fetch|network|terminated/i.test(error.message);
};
