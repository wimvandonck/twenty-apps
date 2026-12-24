const statusOf = (error: unknown): number | null => {
  const status = (error as { status?: unknown } | null | undefined)?.status;

  return typeof status === 'number' ? status : null;
};

export const isRateLimited = (error: unknown): boolean => statusOf(error) === 429;

// Whether the same call can succeed a little later: a rate limit, a server
// error or a lost connection.
export const isTransientError = (error: unknown): boolean => {
  const status = statusOf(error);

  return status !== null
    ? status === 429 || status >= 500
    : (error instanceof TypeError && /fetch|network|terminated/i.test(error.message)) ||
        // The app's own key-value store only names the status in its message.
        (error instanceof Error && /\bHTTP (429|5\d\d)\b/.test(error.message));
};
