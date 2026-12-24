import { createHash } from 'node:crypto';

const WINDOW_MS = 10 * 60 * 1000;
// Room for a few people behind one address, such as an office.
const MAX_PER_VISITOR = 20;
// The address comes from a header a sender can make up, so a form as a whole
// has a limit too.
const MAX_PER_FORM = 200;
// Bounds the size of the stored entry.
const MAX_VISITORS = 1000;

type SubmissionCount = { startedAt: number; total: number; byVisitor: Record<string, number> };

export type CountStore = {
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: unknown) => Promise<void>;
};

const isCount = (value: unknown): value is SubmissionCount =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as SubmissionCount).startedAt === 'number' &&
  typeof (value as SubmissionCount).total === 'number' &&
  typeof (value as SubmissionCount).byVisitor === 'object' &&
  (value as SubmissionCount).byVisitor !== null;

const keyOf = (formId: string) => `submissions:${formId.toLowerCase()}`;

const readCount = async (store: CountStore, formId: string, now: number): Promise<SubmissionCount> => {
  const stored = await store.get(keyOf(formId));

  return isCount(stored) && now >= stored.startedAt && now - stored.startedAt < WINDOW_MS
    ? stored
    : { startedAt: now, total: 0, byVisitor: {} };
};

const logFailure = (error: unknown) =>
  console.error(`Submissions could not be counted: ${error instanceof Error ? error.name : 'unknown error'}`);

// Counts an attempt of a visitor and tells whether it may go on. The store
// cannot add atomically, so attempts at the same moment may be counted as
// one. A store that fails never keeps visitors out.
export const countAttempt = async (
  store: CountStore,
  formId: string,
  ipAddress: string | undefined,
  now = Date.now(),
): Promise<boolean> => {
  // The address itself is not kept.
  const visitor = createHash('sha256').update(`${keyOf(formId)}:${ipAddress ?? ''}`).digest('hex').slice(0, 16);

  try {
    const count = await readCount(store, formId, now);
    const byThisVisitor = count.byVisitor[visitor] ?? 0;

    // Without an address nobody can be told apart, so only the form's limit counts.
    if (count.total >= MAX_PER_FORM || (ipAddress !== undefined && byThisVisitor >= MAX_PER_VISITOR)) {
      return false;
    }

    if (byThisVisitor > 0 || Object.keys(count.byVisitor).length < MAX_VISITORS) {
      await store.set(keyOf(formId), { ...count, byVisitor: { ...count.byVisitor, [visitor]: byThisVisitor + 1 } });
    }
  } catch (error) {
    logFailure(error);
  }

  return true;
};

// Counts a submission that passed the checks towards the form's limit. One
// with mistakes does not count, so nobody closes a form with empty requests.
export const countAccepted = async (store: CountStore, formId: string, now = Date.now()): Promise<void> => {
  try {
    const count = await readCount(store, formId, now);

    await store.set(keyOf(formId), { ...count, total: count.total + 1 });
  } catch (error) {
    logFailure(error);
  }
};
