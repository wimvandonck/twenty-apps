// Runs an update for every item, a few at a time. One that fails is logged
// and counted; the others still run.
export const updateInChunks = async <T>(
  items: T[],
  update: (item: T) => Promise<unknown>,
  chunkSize = 10,
): Promise<{ updated: number; failed: number }> => {
  let failed = 0;

  for (let start = 0; start < items.length; start += chunkSize) {
    const results = await Promise.allSettled(items.slice(start, start + chunkSize).map((item) => update(item)));

    for (const result of results) {
      if (result.status === 'rejected') {
        failed += 1;
        console.error('Update failed', result.reason);
      }
    }
  }

  return { updated: items.length - failed, failed };
};
