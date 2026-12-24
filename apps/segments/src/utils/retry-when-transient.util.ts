import { RetryableLogicFunctionError } from 'twenty-sdk/logic-function';

import { isTransientError } from 'src/utils/is-rate-limited.util';
import { type RecalculateResult } from 'src/utils/recalculate-segment.util';

// Twenty reports a change once and runs the function again only when asked.
// A static segment is not calculated again by itself, so a change that met an
// outage would be lost.
export const retryWhenTransient = async (calculate: () => Promise<RecalculateResult>): Promise<RecalculateResult> => {
  let result: RecalculateResult;

  try {
    result = await calculate();
  } catch (error) {
    throw isTransientError(error) ? new RetryableLogicFunctionError(error instanceof Error ? error.message : String(error)) : error;
  }

  if (result.isTransient) {
    throw new RetryableLogicFunctionError(result.error ?? 'Twenty could not be reached');
  }

  return result;
};
