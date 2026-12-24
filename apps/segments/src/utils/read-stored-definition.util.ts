import { type SegmentDefinition } from 'src/types/segment-definition';
import { parseDefinition } from 'src/utils/parse-definition.util';

// The definition the editor starts from. One that cannot be read gives an
// error, so the editor does not quietly replace it with an empty one.
export const readStoredDefinition = (stored: unknown): { definition: SegmentDefinition; error: string | null } => {
  const empty: SegmentDefinition = { match: 'ALL', conditions: [] };

  if (stored === null || stored === undefined || stored === '') {
    return { definition: empty, error: null };
  }

  try {
    return { definition: parseDefinition(stored), error: null };
  } catch (error) {
    return { definition: empty, error: error instanceof Error ? error.message : String(error) };
  }
};
