// Two runs can change the same list membership at once. Twenty then refuses the
// second one, for which the work is done.
const hasBody = (error: unknown, statuses: number[], text: RegExp): boolean => {
  const { status, body } = (error ?? {}) as { status?: unknown; body?: unknown };

  return statuses.includes(status as number) && text.test(JSON.stringify(body ?? ''));
};

export const isAddedAlready = (error: unknown): boolean => hasBody(error, [400, 409], /duplicate entry/i);

export const isRemovedAlready = (error: unknown): boolean => hasBody(error, [400, 404], /record not found/i);
