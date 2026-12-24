import { RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';

import { fetchAllPages } from 'src/utils/fetch-all-pages.util';

export type RestRecord = { id: string } & Record<string, unknown>;

type OneResponse = { data: Record<string, RestRecord | null> };

// The few REST calls the automations need.
export const restRecords = (client: RestApiClient = new RestApiClient()) => ({
  // Every matching record, past the 200 one call returns.
  list: (namePlural: string, filter: string, max = 10_000): Promise<RestRecord[]> =>
    fetchAllPages<RestRecord>((path, query) => client.get(path, { query }), `/rest/${namePlural}`, { filter }, max),
  get: async (namePlural: string, id: string): Promise<RestRecord | null> => {
    try {
      const response = await client.get<OneResponse>(`/rest/${namePlural}/${id}`);

      return Object.values(response.data)[0] ?? null;
    } catch {
      return null;
    }
  },
  // Like get, but null only for a record that does not exist: an outage of
  // Twenty is thrown instead of being taken for a missing record.
  getOrFail: async (namePlural: string, id: string): Promise<RestRecord | null> => {
    try {
      const response = await client.get<OneResponse>(`/rest/${namePlural}/${id}`);

      return Object.values(response.data)[0] ?? null;
    } catch (error) {
      if (error instanceof RestApiClientError &&
        (error.status === 404 || (error.status === 400 && /not found/i.test(JSON.stringify(error.body ?? ''))))) {
        return null;
      }

      throw error;
    }
  },
  update: async (namePlural: string, id: string, data: Record<string, unknown>): Promise<void> => {
    await client.patch(`/rest/${namePlural}/${id}`, data);
  },
});
