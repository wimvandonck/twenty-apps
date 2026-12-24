import { RestApiClient } from 'twenty-client-sdk/rest';
import { describe, expect, it, vi } from 'vitest';

import { createRecordApi } from 'src/twenty-client/create-record-api';

const createApi = (body: unknown) => {
  const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }));

  return { fetchMock, api: createRecordApi(new RestApiClient({ baseUrl: 'https://crm.example.com', token: 'x', fetch: fetchMock as typeof fetch })) };
};

describe('createRecordApi', () => {
  it('removes a record the way the app is allowed to: into the trash', async () => {
    const { api, fetchMock } = createApi({ data: {} });

    await api.remove('companies', 'company-id');

    const [url, init] = fetchMock.mock.calls[0];

    expect(init?.method).toBe('DELETE');
    expect(String(url)).toBe('https://crm.example.com/rest/companies/company-id?soft_delete=true');
  });

  it('refuses to update a record it cannot read', async () => {
    await expect(createApi({ data: { person: null } }).api.read('people', 'ada')).rejects.toThrow();
    expect(await createApi({ data: { person: { id: 'ada' } } }).api.read('people', 'ada')).toEqual({ id: 'ada' });
  });
});
