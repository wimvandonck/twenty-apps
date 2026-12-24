import { type TwentyApi } from 'src/twenty-client/create-twenty-api';
import { recalculateSegment, type RecalculateResult } from 'src/utils/recalculate-segment.util';

// The function may run for 300 seconds; no segment is started after this.
const BUDGET_MS = 200_000;

// Segments never calculated first, then the one calculated longest ago, so
// a run that is cut short starts with what the last one did not reach.
export const oldestCalculationFirst = (segments: { id: string; lastCalculatedAt: string | null }[]): string[] =>
  [...segments]
    .sort((a, b) => (a.lastCalculatedAt ?? '').localeCompare(b.lastCalculatedAt ?? ''))
    .map((segment) => segment.id);

// Brings the list of every dynamic segment up to date and finishes static
// ones that were cut short. A segment that fails
// is reported and does not stop the others.
export const recalculateSegments = async (
  api: TwentyApi,
  {
    recalculate = recalculateSegment,
    clock = Date.now,
    budgetMs = BUDGET_MS,
    stopWorkAt,
  }: { recalculate?: typeof recalculateSegment; clock?: () => number; budgetMs?: number; stopWorkAt?: number } = {},
) => {
  const startedAt = clock();
  const segmentIds = oldestCalculationFirst(await api.fetchSegmentsToCalculate());
  const results: RecalculateResult[] = [];

  for (const segmentId of segmentIds) {
    if (clock() - startedAt >= budgetMs) {
      break;
    }

    try {
      results.push(await recalculate(api, segmentId, new Date(), { isContinuing: true, stopWorkAt }));
    } catch (error) {
      console.error(`Segment ${segmentId} could not be recalculated`, error);
      results.push({ segmentId, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return { results, postponed: segmentIds.length - results.length };
};
