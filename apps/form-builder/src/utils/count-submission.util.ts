import { createHash } from 'node:crypto';

const WINDOW_MS = 10 * 60 * 1000;
// Room for a few people behind one address, such as an office.
const MAX_PER_VISITOR = 20;
// The address comes from a header a sender can make up, so a form as a whole
// has a limit too. It also bounds the size of the stored entry.
const MAX_PER_FORM = 200;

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

// Counts one submission of a form and tells whether it may go on. The store
// cannot add atomically, so submissions at the same moment may be counted as
// one. A store that fails never keeps visitors out.
export const countSubmission = async (
  store: CountStore,
  formId: string,
  ipAddress: string | undefined,
  now = Date.now(),
): Promise<boolean> => {
  const key = `submissions:${formId.toLowerCase()}`;
  // The address itself is not kept.
  const visitor = createHash('sha256').update(`${key}:${ipAddress ?? ''}`).digest('hex').slice(0, 16);

  try {
    const stored = await store.get(key);
    const count =
      isCount(stored) && now >= stored.startedAt && now - stored.startedAt < WINDOW_MS
        ? stored
        : { startedAt: now, total: 0, byVisitor: {} };
    const byThisVisitor = count.byVisitor[visitor] ?? 0;

    // Without an address nobody can be told apart, so only the form's limit counts.
    if (count.total >= MAX_PER_FORM || (ipAddress !== undefined && byThisVisitor >= MAX_PER_VISITOR)) {
      return false;
    }

    await store.set(key, {
      startedAt: count.startedAt,
      total: count.total + 1,
      byVisitor: { ...count.byVisitor, [visitor]: byThisVisitor + 1 },
    });
  } catch (error) {
    console.error(`Submissions could not be counted: ${error instanceof Error ? error.name : 'unknown error'}`);
  }

  return true;
};
