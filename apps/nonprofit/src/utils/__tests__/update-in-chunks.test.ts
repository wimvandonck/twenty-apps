import { describe, expect, it, vi } from 'vitest';

import { updateInChunks } from 'src/utils/update-in-chunks.util';

describe('updateInChunks', () => {
  it('updates at most ten at a time and all of them in the end', async () => {
    let running = 0;
    let most = 0;
    const update = vi.fn(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
    });

    expect(await updateInChunks(Array.from({ length: 25 }, (_, index) => index), update)).toEqual({ updated: 25, failed: 0 });
    expect(update).toHaveBeenCalledTimes(25);
    expect(most).toBe(10);
  });

  it('goes on after a failure and counts it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const update = vi.fn(async (item: number) => (item % 5 === 0 ? Promise.reject(new Error('refused')) : undefined));

    expect(await updateInChunks(Array.from({ length: 25 }, (_, index) => index), update)).toEqual({ updated: 20, failed: 5 });
    expect(update).toHaveBeenCalledTimes(25);
    error.mockRestore();
  });

  it('does nothing for an empty list', async () => {
    expect(await updateInChunks([], vi.fn())).toEqual({ updated: 0, failed: 0 });
  });
});
