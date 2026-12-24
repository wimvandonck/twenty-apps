import { RetryableLogicFunctionError } from 'twenty-sdk/logic-function';

// Twenty runs a function that reacts to a change once, and again only when it
// asks for it. Every step wrapped in this is safe to repeat.
export const retrying = async <T>(step: () => Promise<T>): Promise<T> => {
  try {
    return await step();
  } catch (error) {
    throw new RetryableLogicFunctionError(error instanceof Error ? error.message : String(error));
  }
};
