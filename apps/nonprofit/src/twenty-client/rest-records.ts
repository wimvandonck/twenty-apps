import { RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';

import { fetchAllPages } from 'src/utils/fetch-all-pages.util';

export type RestRecord = { id: string } & Record<string, unknown>;

type OneResponse = { data: Record<string, RestRecord | null> };

const RATE_LIMIT_PAUSE_MS = 10_000;

// Without stopWaitingAt, a request refused by the rate limit fails at once.
type Patience = { stopWaitingAt?: number; clock?: () => number; sleep?: (ms: number) => Promise<unknown> };

// The few REST calls the automations need.
export const restRecords = (
  client: RestApiClient = new RestApiClient(),
  { stopWaitingAt = 0, clock = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: Patience = {},
) => {
  // Twenty allows about 100 requests a minute per workspace.
  const patiently = async <T>(request: () => Promise<T>): Promise<T> => {
    for (;;) {
      try {
        return await request();
      } catch (error) {
        const isRateLimited = error instanceof RestApiClientError && error.status === 429;

        if (!isRateLimited || clock() + RATE_LIMIT_PAUSE_MS > stopWaitingAt) {
          throw error;
        }

        await sleep(RATE_LIMIT_PAUSE_MS);
      }
    }
  };

  return {
    // Every matching record, past the 200 one call returns.
    list: (namePlural: string, filter: string, max = 10_000): Promise<RestRecord[]> =>
      fetchAllPages<RestRecord>((path, query) => patiently(() => client.get(path, { query })), `/rest/${namePlural}`, { filter }, max),
    // Null only for a record that does not exist: an outage of Twenty is
    // thrown instead of being taken for a missing record.
    getOrFail: async (namePlural: string, id: string): Promise<RestRecord | null> => {
      try {
        const response = await patiently(() => client.get<OneResponse>(`/rest/${namePlural}/${id}`));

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
      await patiently(() => client.patch(`/rest/${namePlural}/${id}`, data));
    },
  };
};
