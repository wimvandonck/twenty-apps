import { describe, expect, it, vi } from 'vitest';
import { type RestApiClient, RestApiClientError } from 'twenty-client-sdk/rest';

import { createTwentyDeps } from 'src/twenty-client/create-twenty-deps';

const failure = (status: number, body?: unknown) => new RestApiClientError(`Request failed with status ${status}`, { status, body });

// A REST client that answers each path from a table; an Error is thrown.
const client = (answers: Record<string, unknown>) => {
  const get = vi.fn(async (path: string) => {
    const answer = answers[path];

    if (answer instanceof Error) {
      throw answer;
    }

    return answer;
  });

  return { get, deps: createTwentyDeps({ get } as unknown as RestApiClient) };
};

const consents = { data: { consents: [{ id: 'c1', emailTypeId: 'news', status: 'GRANTED' }] } };

describe('createTwentyDeps', () => {
  it('gives nobody for a person that does not exist', async () => {
    expect(await client({ '/rest/people/gone': failure(404) }).deps.getPerson('gone')).toBeNull();
    expect(
      await client({ '/rest/people/gone': failure(400, { messages: ['Record not found'] }) }).deps.getPerson('gone'),
    ).toBeNull();
  });

  it('fails when Twenty cannot answer, instead of treating the person as gone', async () => {
    await expect(client({ '/rest/people/ann': failure(503) }).deps.getPerson('ann')).rejects.toThrow('503');
    await expect(client({ '/rest/people/ann': failure(429) }).deps.getPerson('ann')).rejects.toThrow('429');
    await expect(client({ '/rest/people/ann': failure(400, { messages: ['Invalid id'] }) }).deps.getPerson('ann')).rejects.toThrow('400');
  });

  it('fails when the email types cannot be read, instead of leaving consents out', async () => {
    const { deps } = client({ '/rest/consents': consents, '/rest/emailTypes': failure(429) });

    await expect(deps.getConsents('ann')).rejects.toThrow('429');
  });

  it('reads the email types once per run and skips consents of a type that is gone', async () => {
    const { deps, get } = client({
      '/rest/consents': {
        data: {
          consents: [
            { id: 'c1', emailTypeId: 'news', status: 'GRANTED' },
            { id: 'c2', emailTypeId: 'deleted', status: 'GRANTED' },
            { id: 'c3', emailTypeId: 'actions', status: 'WITHDRAWN' },
          ],
        },
      },
      '/rest/emailTypes': {
        data: {
          emailTypes: [
            { id: 'news', name: 'Nieuwsbrief' },
            { id: 'actions', name: 'Acties' },
          ],
        },
      },
    });

    const expected = [
      { emailTypeName: 'Nieuwsbrief', isGranted: true },
      { emailTypeName: 'Acties', isGranted: false },
    ];

    expect(await deps.getConsents('ann')).toEqual(expected);
    expect(await deps.getConsents('bob')).toEqual(expected);
    expect(get.mock.calls.filter(([path]) => path.startsWith('/rest/emailTypes'))).toHaveLength(1);
  });
});
