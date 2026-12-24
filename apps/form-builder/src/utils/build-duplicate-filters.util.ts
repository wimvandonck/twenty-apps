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

// Twenty keeps only the domain of a company, without www. and without a page.
const domainVariants = (address: string): string[] => {
  const domain = URL.canParse(address) ? new URL(address).hostname.replace(/^www\./, '') : '';

  return domain === '' ? [] : [domain, `www.${domain}`, `https://${domain}`, `https://www.${domain}`].filter(isSafe);
};

const isCompanyDomain = (record: FormRecord, name: string): boolean =>
  record.objectNamePlural === 'companies' && name === 'domainName';

// The REST filters that find the record Twenty refused to add twice: by the
// domain of a company first, then by the email addresses of the submission and
// its other web addresses.
export const buildDuplicateFilters = (record: FormRecord, data: Record<string, unknown>): DuplicateFilter[] => {
  const fields = [...record.fields].sort(
    (a, b) => Number(isCompanyDomain(record, b.name)) - Number(isCompanyDomain(record, a.name)),
  );
  const emails = fields.flatMap(({ name, type }): DuplicateFilter[] => {
    const email = (data[name] as { primaryEmail?: unknown } | undefined)?.primaryEmail;

    return type === 'EMAILS' && isSafe(email) ? [{ type, filter: `${name}.primaryEmail[eq]:"${email}"` }] : [];
  });
  const links = fields.flatMap(({ name, type }): DuplicateFilter[] => {
    const address = (data[name] as { primaryLinkUrl?: unknown } | undefined)?.primaryLinkUrl;
    const variants =
      type === 'LINKS' && typeof address === 'string'
        ? [...new Set([...linkVariants(address), ...(isCompanyDomain(record, name) ? domainVariants(address) : [])])]
        : [];

    return variants.length > 0
      ? [{ type, filter: `${name}.primaryLinkUrl[in]:[${variants.map((variant) => `"${variant}"`).join(',')}]` }]
      : [];
  });

  return fields.some(({ name }) => isCompanyDomain(record, name)) ? [...links, ...emails] : [...emails, ...links];
};
