import { type RecordStore } from 'src/types/record-store';
import { isRateLimited } from 'src/utils/is-transient-error.util';

const RATE_LIMIT_PAUSE_MS = 10_000;

export type Patience = { stopWaitingAt: number; clock?: () => number; sleep?: (ms: number) => Promise<unknown> };

// A store that waits when Twenty's limit on requests is reached (about 100 a
// minute) instead of failing, until stopWaitingAt. Every refused call was not
// carried out, so it is safe to send again.
export const createPatientStore = (
  store: RecordStore,
  { stopWaitingAt, clock = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: Patience,
): RecordStore => {
  const patiently =
    <Args extends unknown[], T>(request: (...args: Args) => Promise<T>) =>
    async (...args: Args): Promise<T> => {
      for (;;) {
        try {
          return await request(...args);
        } catch (error) {
          if (!isRateLimited(error) || clock() + RATE_LIMIT_PAUSE_MS > stopWaitingAt) {
            throw error;
          }

          await sleep(RATE_LIMIT_PAUSE_MS);
        }
      }
    };

  return {
    find: patiently(store.find),
    page: patiently(store.page),
    findOne: patiently(store.findOne),
    create: patiently(store.create),
    update: patiently(store.update),
    remove: patiently(store.remove),
  };
};
