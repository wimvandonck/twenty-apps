import { RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';

import { type RecordStore, type StoredRecord } from 'src/types/record-store';
import { buildRestFilter } from 'src/utils/build-rest-filter.util';
import { fetchAllPages } from 'src/utils/fetch-all-pages.util';

type ListResponse = { data: Record<string, StoredRecord[]> };
type OneResponse = { data: Record<string, StoredRecord | null> };

const first = <T>(data: Record<string, T>): T | undefined => Object.values(data)[0];

// Record operations over Twenty's REST API.
export const createRecordStore = (client: RestApiClient = new RestApiClient()): RecordStore => ({
  find: async (name, where, options) => {
    const query: Record<string, string | number> = { limit: options?.limit ?? 60 };
    const filter = buildRestFilter(where);

    if (filter) {
      query.filter = filter;
    }

    if (options?.orderBy) {
      const direction = options.orderBy.direction === 'asc' ? 'AscNullsFirst' : 'DescNullsLast';

      query.order_by = `${options.orderBy.field}[${direction}]`;
    }

    // More than one call returns: follow the cursor.
    if (!options?.limit || options.limit > 200) {
      return fetchAllPages<StoredRecord>(
        (path, pageQuery) => client.get(path, { query: pageQuery }),
        `/rest/${name}`,
        Object.fromEntries(Object.entries(query).filter(([key]) => key !== 'limit')),
        options?.limit,
      );
    }

    const response = await client.get<ListResponse>(`/rest/${name}`, { query });

    return first(response.data) ?? [];
  },
  page: async (name, { orderBy, until, after, limit }) => {
    const response = await client.get<ListResponse & { pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } }>(`/rest/${name}`, {
      query: {
        limit,
        order_by: `${orderBy}[AscNullsFirst]`,
        filter: `${orderBy}[lte]:"${until}"`,
        ...(after ? { starting_after: after } : {}),
      },
    });

    return {
      records: first(response.data) ?? [],
      endCursor: response.pageInfo?.endCursor || null,
      hasNextPage: response.pageInfo?.hasNextPage === true,
    };
  },
  findOne: async (name, id) => {
    try {
      const response = await client.get<OneResponse>(`/rest/${name}/${id}`);

      return first(response.data) ?? null;
    } catch (error) {
      // Only a 404 means the record is gone. A rate limit or a server error
      // must not pass for that: the caller would drop work or refuse a valid link.
      if (error instanceof RestApiClientError &&
        (error.status === 404 || (error.status === 400 && /not found/i.test(JSON.stringify(error.body ?? ''))))) {
        return null;
      }

      throw error;
    }
  },
  create: async (name, data) => {
    const response = await client.post<OneResponse>(`/rest/${name}`, data);
    const record = first(response.data);

    if (!record) {
      throw new Error(`Creating a record in ${name} returned nothing`);
    }

    return record;
  },
  update: async (name, id, data) => {
    await client.patch(`/rest/${name}/${id}`, data);
  },
  remove: async (name, id) => {
    // Without soft_delete Twenty destroys the record, which the app's role does not allow.
    await client.delete(`/rest/${name}/${id}`, { query: { soft_delete: true } });
  },
});
