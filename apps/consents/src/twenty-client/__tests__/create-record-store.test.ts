import { RestApiClient } from 'twenty-client-sdk/rest';
import { expect, it, vi } from 'vitest';

import { createRecordStore } from 'src/twenty-client/create-record-store';

it('removes a record into the trash, because the role of the app may not destroy records', async () => {
  const fetchMock = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));

  await createRecordStore(new RestApiClient({ baseUrl: 'https://crm.test', token: 't', fetch: fetchMock as typeof fetch })).remove('messageListMembers', 'm');

  expect(fetchMock).toHaveBeenCalledWith(
    'https://crm.test/rest/messageListMembers/m?soft_delete=true',
    expect.objectContaining({ method: 'DELETE' }),
  );
});
