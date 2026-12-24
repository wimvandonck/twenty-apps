// Whether Twenty refused a write because of a phone number: it checks numbers
// per country, which the form cannot.
export const isPhoneRefusal = (error: unknown): boolean => {
  const { status, body } = (error ?? {}) as { status?: unknown; body?: unknown };

  return status === 400 && /phone (number|country|calling)|country code/i.test(JSON.stringify(body ?? ''));
};
