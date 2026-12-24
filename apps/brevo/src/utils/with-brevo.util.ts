import { RetryableLogicFunctionError } from 'twenty-sdk/logic-function';

import { createBrevoDeps } from 'src/brevo-client/create-brevo-deps';
import { createTwentyDeps, type Patience } from 'src/twenty-client/create-twenty-deps';
import { type BrevoDeps, type TwentyDeps } from 'src/types/brevo-deps';
import { isTransientError } from 'src/utils/is-transient-error.util';
import { readBrevoConfig } from 'src/utils/read-brevo-config.util';

// Runs a sync step when a Brevo key is set; does nothing otherwise. Twenty
// only runs a function again when it asks for it, so a failure that can pass
// asks; every step is safe to repeat.
export const withBrevo = async <T>(
  step: (twenty: TwentyDeps, brevo: BrevoDeps) => Promise<T>,
  patience?: Patience,
): Promise<T | { skipped: string }> => {
  const config = readBrevoConfig();

  if (!config.apiKey) {
    return { skipped: 'no Brevo API key' };
  }

  try {
    return await step(createTwentyDeps(undefined, patience), createBrevoDeps(config.apiKey, config.folderName));
  } catch (error) {
    if (isTransientError(error)) {
      throw new RetryableLogicFunctionError(error instanceof Error ? error.message : String(error));
    }

    throw error;
  }
};
