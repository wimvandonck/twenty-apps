// Preference links the hourly run fills in at most, so it ends within its
// time limit. The run after installing fills in all of them.
export const BACKFILL_LINKS_PER_RUN = 300;

// Calls to Twenty the app makes at the same time when it reads in bulk.
export const REST_CONCURRENCY = 10;

// The hourly run may take 600 seconds and starts nothing new after this.
export const HOURLY_RUN_BUDGET_MS = 540_000;
