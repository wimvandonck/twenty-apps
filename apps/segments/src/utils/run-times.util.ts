// A function may run for 300 seconds. After this no more people are added
// or removed, so the result can still be saved.
const WORK_MS = 230_000;
// After this a request refused by the rate limit is not repeated.
const WAIT_MS = 285_000;

export type RunTimes = { stopWorkAt: number; stopWaitingAt: number };

export const runTimes = (startedAt: number = Date.now()): RunTimes => ({
  stopWorkAt: startedAt + WORK_MS,
  stopWaitingAt: startedAt + WAIT_MS,
});
