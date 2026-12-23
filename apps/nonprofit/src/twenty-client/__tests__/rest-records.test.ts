import { type RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';
import { describe, expect, it, vi } from 'vitest';

import { restRecords } from 'src/twenty-client/rest-records';

const failing = (status: number) =>
  ({ get: vi.fn(async () => Promise.reject(new RestApiClientError(`failed with status ${status}`, { status }))) }) as unknown as RestApiClient;

describe('restRecords.getOrFail', () => {
  it('gives the record, or null when Twenty does not know it', async () => {
    const found = { get: vi.fn(async () => ({ data: { payment: { id: 'pay-1', status: 'PAID' } } })) } as unknown as RestApiClient;

    expect(await restRecords(found).getOrFail('payments', 'pay-1')).toEqual({ id: 'pay-1', status: 'PAID' });
    expect(await restRecords(failing(404)).getOrFail('payments', 'pay-1')).toBeNull();
  });

  it('fails when Twenty cannot answer', async () => {
    await expect(restRecords(failing(500)).getOrFail('payments', 'pay-1')).rejects.toMatchObject({ status: 500 });
  });
});
