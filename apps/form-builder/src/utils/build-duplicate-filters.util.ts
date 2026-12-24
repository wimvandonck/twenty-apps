import { type FormField } from 'src/types/form-field';
import { type FormRecord } from 'src/types/form-record';

export type DuplicateFilter = { type: FormField['type']; filter: string };

// Quotes and backslashes would break out of the quoted filter value.
const isSafe = (text: unknown): text is string => typeof text === 'string' && text !== '' && !/["\\]/.test(text);

// The ways one web address can be stored: with or without a slash at the end
// and, for a bare domain, without https://.
const linkVariants = (address: string): string[] => {
  const bare = address.replace(/\/+$/, '');
  const variants = [address, bare, `${bare}/`];

  if (URL.canParse(address)) {
    const { hostname, origin, pathname, search } = new URL(address);

    if (pathname === '/' && search === '') {
      variants.push(origin, `https://${hostname}`, hostname);
    }
  }

  return [...new Set(variants)].filter(isSafe);
};

// The REST filters that find the record Twenty refused to add twice: by the
// email addresses of the submission first, then by its web addresses.
export const buildDuplicateFilters = (record: FormRecord, data: Record<string, unknown>): DuplicateFilter[] => {
  const emails = record.fields.flatMap(({ name, type }): DuplicateFilter[] => {
    const email = (data[name] as { primaryEmail?: unknown } | undefined)?.primaryEmail;

    return type === 'EMAILS' && isSafe(email) ? [{ type, filter: `${name}.primaryEmail[eq]:"${email}"` }] : [];
  });
  const links = record.fields.flatMap(({ name, type }): DuplicateFilter[] => {
    const address = (data[name] as { primaryLinkUrl?: unknown } | undefined)?.primaryLinkUrl;
    const variants = type === 'LINKS' && typeof address === 'string' ? linkVariants(address) : [];

    return variants.length > 0
      ? [{ type, filter: `${name}.primaryLinkUrl[in]:[${variants.map((variant) => `"${variant}"`).join(',')}]` }]
      : [];
  });

  return [...emails, ...links];
};
