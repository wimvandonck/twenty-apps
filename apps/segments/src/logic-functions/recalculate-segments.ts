import { defineLogicFunction } from 'twenty-sdk/define';

import { RECALCULATE_SEGMENTS_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER } from 'src/constants/data-model';
import { createTwentyApi } from 'src/twenty-client/create-twenty-api';
import { recalculateSegments } from 'src/utils/recalculate-segments.util';

// Keeps every dynamic segment's list up to date.
const handler = async () => recalculateSegments(createTwentyApi());

export default defineLogicFunction({
  universalIdentifier: RECALCULATE_SEGMENTS_LOGIC_FUNCTION_UNIVERSAL_IDENTIFIER,
  name: 'recalculate-segments',
  description: 'Recalculates every dynamic segment and updates its list',
  timeoutSeconds: 300,
  handler,
  cronTriggerSettings: { pattern: '*/15 * * * *' },
});
