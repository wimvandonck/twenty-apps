import { type BrevoContact, type BrevoDeps } from 'src/types/brevo-deps';
import { BrevoError } from 'src/utils/brevo-error.util';

const BREVO_API = 'https://api.brevo.com/v3';
// The most one call returns.
const CONTACTS_PAGE = 1000;
const FOLDERS_PAGE = 50;

// A contact can have only a phone number and then has no email.
const toContact = (row: Record<string, unknown>): BrevoContact[] =>
  typeof row.email === 'string' && row.email !== ''
    ? [
        {
          email: row.email,
          listIds: Array.isArray(row.listIds) ? row.listIds.filter((id): id is number => typeof id === 'number') : [],
          attributes: (row.attributes ?? {}) as Record<string, unknown>,
        },
      ]
    : [];

// Brevo's contacts API with an API key. Attributes and the folder are looked
// up once per run.
export const createBrevoDeps = (apiKey: string, folderName: string): BrevoDeps => {
  const known = new Set<string>();
  let folderId: number | null = null;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${BREVO_API}${path}`, {
      method,
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;

    const reset = Number(response.headers?.get('x-sib-ratelimit-reset') || NaN);

    return { ok: response.ok, status: response.status, json, retryAfterSeconds: Number.isFinite(reset) ? reset : null };
  };
  const fail = (what: string, result: Awaited<ReturnType<typeof call>>) =>
    new BrevoError(
      `Brevo ${what} failed (${result.status}): ${String(result.json.message ?? '')}`,
      result.status,
      result.retryAfterSeconds,
    );

  // Every row of a paged list, such as the folders.
  const readAll = async <T>(path: string, key: string): Promise<T[]> => {
    const rows: T[] = [];

    for (;;) {
      const result = await call('GET', `${path}?limit=${FOLDERS_PAGE}&offset=${rows.length}&sort=asc`);

      if (!result.ok) {
        throw fail(`reading the ${key}`, result);
      }

      const page = (result.json[key] as T[] | undefined) ?? [];

      rows.push(...page);

      if (page.length < FOLDERS_PAGE) {
        return rows;
      }
    }
  };

  const getFolderId = async (): Promise<number> => {
    if (folderId === null) {
      const folders = await readAll<{ id: number; name: string }>('/contacts/folders', 'folders');
      const existing = folders.find((folder) => folder.name === folderName);

      if (existing) {
        folderId = existing.id;
      } else {
        const created = await call('POST', '/contacts/folders', { name: folderName });

        if (!created.ok) {
          throw fail('creating the folder', created);
        }

        folderId = created.json.id as number;
      }
    }

    return folderId;
  };

  return {
    ensureAttribute: async (name, type) => {
      if (known.has(name)) {
        return;
      }

      const result = await call('POST', `/contacts/attributes/normal/${encodeURIComponent(name)}`, { type });

      // 400 means the attribute exists already.
      if (!result.ok && result.status !== 400) {
        throw fail(`creating attribute ${name}`, result);
      }

      known.add(name);
    },
    createList: async (name) => {
      const list = await call('POST', '/contacts/lists', { name, folderId: await getFolderId() });

      if (!list.ok) {
        throw fail(`creating list ${name}`, list);
      }

      return list.json.id as number;
    },
    findEmptyList: async (name, usedIds) => {
      const lists = await readAll<{ id: number; name: string; uniqueSubscribers?: number }>(
        `/contacts/folders/${await getFolderId()}/lists`,
        'lists',
      );

      return lists.find((entry) => entry.name === name && entry.uniqueSubscribers === 0 && !usedIds.includes(entry.id))?.id ?? null;
    },
    hasList: async (brevoListId) => {
      const result = await call('GET', `/contacts/lists/${brevoListId}`);

      if (!result.ok && result.status !== 404) {
        throw fail(`reading list ${brevoListId}`, result);
      }

      return result.ok;
    },
    deleteList: async (brevoListId) => {
      const result = await call('DELETE', `/contacts/lists/${brevoListId}`);

      if (!result.ok && result.status !== 404) {
        throw fail(`deleting list ${brevoListId}`, result);
      }
    },
    getContact: async (email) => {
      const result = await call('GET', `/contacts/${encodeURIComponent(email)}?identifierType=email_id`);

      if (result.status === 404) {
        return null;
      }

      if (!result.ok) {
        throw fail('reading a contact', result);
      }

      return toContact({ ...result.json, email })[0];
    },
    getContacts: async () => {
      const contacts: BrevoContact[] = [];

      // Oldest first, so a contact added meanwhile does not shift the pages.
      for (let offset = 0; ; offset += CONTACTS_PAGE) {
        const result = await call('GET', `/contacts?limit=${CONTACTS_PAGE}&offset=${offset}&sort=asc`);

        if (!result.ok) {
          throw fail('reading the contacts', result);
        }

        const rows = (result.json.contacts as Array<Record<string, unknown>> | undefined) ?? [];

        contacts.push(...rows.flatMap(toContact));

        if (rows.length < CONTACTS_PAGE) {
          return contacts;
        }
      }
    },
    upsertContact: async (body) => {
      const result = await call('POST', '/contacts', body);

      if (!result.ok) {
        throw fail('saving a contact', result);
      }
    },
    removeFromList: async (brevoListId, emails) => {
      const result = await call('POST', `/contacts/lists/${brevoListId}/contacts/remove`, { emails });

      // 400 means the contacts were not on the list.
      if (!result.ok && result.status !== 400) {
        throw fail('removing contacts from a list', result);
      }
    },
  };
};
