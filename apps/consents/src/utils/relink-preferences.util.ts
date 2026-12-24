import { createHash } from 'node:crypto';

import { type AppConfig } from 'src/types/app-config';
import { type Memo } from 'src/types/memo';
import { type RecordStore } from 'src/types/record-store';
import { buildPreferencesUrl } from 'src/utils/build-preferences-url.util';

const PAGE_SIZE = 200;
const MEMO_KEY = 'relink';

type Progress = { settings: string; after: string | null; isDone: boolean };

// A new signing secret or public address makes every stored preferences link
// stop working. This goes over the people once per change of those settings,
// a part each run, and writes the links that differ. People without a link
// are left to the backfill. Returns how many it wrote.
export const relinkPreferences = async (
  store: RecordStore,
  memo: Memo,
  config: AppConfig,
  now: number,
  { max, stopAt, clock = Date.now }: { max: number; stopAt: number; clock?: () => number },
): Promise<number> => {
  const linkFor = (personId: string) => buildPreferencesUrl(config.publicBaseUrl, personId, config.signingSecret);
  const settings = createHash('sha256').update(linkFor('settings')).digest('hex');
  const stored = await memo.get<Progress>(MEMO_KEY);
  let progress: Progress = stored?.settings === settings ? stored : { settings, after: null, isDone: false };
  let written = 0;

  while (!progress.isDone && written < max && clock() < stopAt) {
    const { records, endCursor, hasNextPage } = await store.page('people', {
      orderBy: 'createdAt',
      until: new Date(now).toISOString(),
      after: progress.after,
      limit: PAGE_SIZE,
    });

    for (const person of records) {
      const link = linkFor(person.id);

      if (person.preferencesUrl && person.preferencesUrl !== link) {
        await store.update('people', person.id, { preferencesUrl: link });
        written += 1;
      }
    }

    progress = { settings, after: endCursor ?? progress.after, isDone: !hasNextPage };
    await memo.set(MEMO_KEY, progress);
  }

  return written;
};
