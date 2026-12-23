// What to log about a failed write. A request's address holds the filter it
// was sent with, such as the visitor's email, so it never goes to the log.
export const describeError = (error: unknown): string => {
  const status = (error as { status?: unknown } | null)?.status;

  if (typeof status === 'number') {
    return `HTTP ${status}`;
  }

  return error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, '[address]') : 'Unknown error';
};
