// Whether Twenty refused a write because of an email address: its own check
// can be stricter than the form's.
export const isEmailRefusal = (error: unknown): boolean => {
  const { status, body } = (error ?? {}) as { status?: unknown; body?: unknown };

  return status === 400 && /for email field|invalid value for emails/i.test(JSON.stringify(body ?? ''));
};
