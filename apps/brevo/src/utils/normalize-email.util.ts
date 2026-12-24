// One spelling of an address everywhere: Brevo and the lookups in Twenty
// must agree on it.
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();
