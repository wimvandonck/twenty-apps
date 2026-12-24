import { type RecordApi } from 'src/types/record-api';

const RATE_LIMIT_PAUSE_MS = 3_000;

export type Patience = {
  // Until when a refused request is tried again.
  stopWaitingAt: number;
  clock?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
  // The answers that are worth another try; only the rate limit by default.
  statuses?: number[];
};

const hasStatus = (error: unknown, statuses: number[]): boolean =>
  statuses.includes((error as { status?: number } | null)?.status ?? 0);

// A request that waits when Twenty's limit on requests is reached instead of
// failing. A refused request was not carried out, so it is safe to send again.
export const patiently =
  <Args extends unknown[], T>(
    request: (...args: Args) => Promise<T>,
    {
      stopWaitingAt,
      clock = Date.now,
      sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      statuses = [429],
    }: Patience,
  ) =>
  async (...args: Args): Promise<T> => {
    for (;;) {
      try {
        return await request(...args);
      } catch (error) {
        if (!hasStatus(error, statuses) || clock() + RATE_LIMIT_PAUSE_MS > stopWaitingAt) {
          throw error;
        }

        await sleep(RATE_LIMIT_PAUSE_MS);
      }
    }
  };

export const createPatientRecordApi = (api: RecordApi, patience: Patience): RecordApi => ({
  findIdByFilter: patiently(api.findIdByFilter, patience),
  read: patiently(api.read, patience),
  create: patiently(api.create, patience),
  update: patiently(api.update, patience),
  remove: patiently(api.remove, patience),
});
