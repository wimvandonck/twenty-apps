import { defineLogicFunction } from 'twenty-sdk/define';

import { RECALCULATE_SEGMENTS_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER } from 'src/constants/data-model';
import { createTwentyApi } from 'src/twenty-client/create-twenty-api';
import { recalculateSegments } from 'src/utils/recalculate-segments.util';
import { runTimes } from 'src/utils/run-times.util';

// Keeps every dynamic segment's list up to date and finishes static ones.
const handler = async () => {
  const { stopWorkAt, stopWaitingAt } = runTimes();

  return recalculateSegments(createTwentyApi(undefined, { stopWaitingAt }), { stopWorkAt });
};

export default defineLogicFunction({
  universalIdentifier: RECALCULATE_SEGMENTS_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER,
  name: 'recalculate-segments',
  description: 'Recalculates every dynamic segment and updates its list',
  timeoutSeconds: 300,
  handler,
  cronTriggerSettings: { pattern: '*/15 * * * *' },
});
