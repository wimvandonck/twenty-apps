// Whether Twenty refused a write because another record has the same unique
// value, such as a person with the same email address.
export const isDuplicateRefusal = (error: unknown): boolean => {
  const { status, body } = (error ?? {}) as { status?: unknown; body?: unknown };

  return status === 400 && /duplicate entry/i.test(JSON.stringify(body ?? ''));
};
