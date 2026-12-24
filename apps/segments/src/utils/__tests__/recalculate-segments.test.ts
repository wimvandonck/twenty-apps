import { describe, expect, it, vi } from 'vitest';

import { type TwentyApi } from 'src/twenty-client/create-twenty-api';
import { oldestCalculationFirst, recalculateSegments } from 'src/utils/recalculate-segments.util';

describe('oldestCalculationFirst', () => {
  it('puts segments never calculated first, then the longest ago', () => {
    expect(
      oldestCalculationFirst([
        { id: 'recent', lastCalculatedAt: '2026-11-14T12:00:00Z' },
        { id: 'old', lastCalculatedAt: '2026-11-13T12:00:00Z' },
        { id: 'never', lastCalculatedAt: null },
      ]),
    ).toEqual(['never', 'old', 'recent']);
  });
});

describe('recalculateSegments', () => {
  const api = (ids: string[]) =>
    ({
      fetchSegmentsToCalculate: vi.fn(async () => ids.map((id) => ({ id, lastCalculatedAt: null }))),
    }) as unknown as TwentyApi;

  it('goes on with the next segment when one throws', async () => {
    const recalculate = vi.fn(async (_api: TwentyApi, segmentId: string) => {
      if (segmentId === 'a') {
        throw new Error('Twenty is busy');
      }

      return { segmentId, matched: 1 };
    });

    expect(await recalculateSegments(api(['a', 'b']), { recalculate })).toEqual({
      results: [
        { segmentId: 'a', error: 'Twenty is busy' },
        { segmentId: 'b', matched: 1 },
      ],
      postponed: 0,
    });
  });

  it('leaves the rest for the next run when time is almost up', async () => {
    let time = 0;
    const recalculate = vi.fn(async (_api: TwentyApi, segmentId: string) => {
      time += 130_000;

      return { segmentId };
    });

    const outcome = await recalculateSegments(api(['a', 'b', 'c']), { recalculate, clock: () => time });

    expect(recalculate).toHaveBeenCalledTimes(2);
    expect(outcome.postponed).toBe(1);
  });
});
