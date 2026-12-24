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
  it('lets one withdrawn consent count over a granted one of the same type', async () => {
    const row = (id: string, emailTypeId: string, status: string) => ({ id, personId: 'ann', emailTypeId, status });
    const rows = [row('1', 'news', 'GRANTED'), row('2', 'news', 'WITHDRAWN'), row('3', 'acts', 'PENDING'), row('4', 'acts', 'GRANTED')];
    const get = vi.fn(async (path: string) =>
      path.includes('emailTypes')
        ? { data: { emailTypes: [{ id: 'news', name: 'Nieuwsbrief' }, { id: 'acts', name: 'Acties' }] } }
        : { data: { consents: rows } },
    );
    const deps = createTwentyDeps({ get } as unknown as RestApiClient);
    const expected = [
      { emailTypeId: 'news', emailTypeName: 'Nieuwsbrief', isGranted: false },
      { emailTypeId: 'acts', emailTypeName: 'Acties', isGranted: true },
    ];

    expect(await deps.getConsents('ann')).toEqual(expected);
    expect((await deps.getConsentsByPerson()).get('ann')).toEqual(expected);
  });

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

  it('waits for the rate limit while reading a large workspace, until its time is up', async () => {
    let time = 0;
    let left = 100;
    const get = async (_path: string, { query }: { query: Record<string, unknown> }) => {
      left -= 1;

      if (left < 0) throw failure(429);

      const page = Number(query.starting_after ?? 0);

      return { data: { people: [{ id: `person-${page}` }] }, pageInfo: { hasNextPage: page < 249, endCursor: String(page + 1) } };
    };
    const deps = (stopWaitingAt: number) =>
      createTwentyDeps({ get } as unknown as RestApiClient, {
        stopWaitingAt,
        clock: () => time,
        sleep: async (ms) => {
          time += ms;
          left = time % 60_000 === 0 ? 100 : left;
        },
      });

    expect(await deps(780_000).getPeople()).toHaveLength(250);
    await expect(deps(time + 5000).getPeople()).rejects.toThrow('429');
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
      { emailTypeId: 'news', emailTypeName: 'Nieuwsbrief', isGranted: true },
      { emailTypeId: 'actions', emailTypeName: 'Acties', isGranted: false },
    ];

    expect(await deps.getConsents('ann')).toEqual(expected);
    expect(await deps.getConsents('bob')).toEqual(expected);
    expect(get.mock.calls.filter(([path]) => path.startsWith('/rest/emailTypes'))).toHaveLength(1);
  });

  it('removes a membership without asking Twenty to destroy it, which the role does not allow', async () => {
    const fetchMock = vi.fn(async (_url: string, init: { method: string }) =>
      new Response(JSON.stringify(init.method === 'GET' ? { data: { messageListMembers: [{ id: 'm1' }] } } : { data: {} })),
    );
    const { RestApiClient } = await import('twenty-client-sdk/rest');
    const rest = new RestApiClient({ baseUrl: 'https://crm.test', token: 't', fetch: fetchMock as never });

    await createTwentyDeps(rest).removeMembership('climate', 'ann');

    const deletes = fetchMock.mock.calls.filter(([, init]) => init.method === 'DELETE').map(([url]) => url);

    expect(deletes).toEqual(['https://crm.test/rest/messageListMembers/m1?soft_delete=true']);
  });

  it('accepts that another app removed the membership first, and no other refusal', async () => {
    const { RestApiClient } = await import('twenty-client-sdk/rest');
    const refusing = (status: number) =>
      new RestApiClient({
        baseUrl: 'https://crm.test',
        token: 't',
        fetch: (async (_url: string, init: { method: string }) =>
          init.method === 'GET'
            ? new Response(JSON.stringify({ data: { messageListMembers: [{ id: 'm1' }] } }))
            : new Response(JSON.stringify({ messages: ['Record not found'] }), { status })) as never,
      });

    await createTwentyDeps(refusing(404)).removeMembership('climate', 'ann');
    await expect(createTwentyDeps(refusing(403)).removeMembership('climate', 'ann')).rejects.toThrow();
  });

  it('reads the lists again after one got its Brevo list', async () => {
    const get = vi.fn(async () => ({ data: { messageLists: [{ id: 'climate', syncWithBrevo: true, requiredEmailTypeId: 'news' }] } }));
    const deps = createTwentyDeps({ get, patch: vi.fn() } as unknown as RestApiClient);

    expect(await deps.getLists()).toEqual([
      { id: 'climate', name: '', isSynced: true, brevoListId: null, requiredEmailTypeId: 'news' },
    ]);
    await deps.getLists();
    expect(get).toHaveBeenCalledTimes(1);
    await deps.setBrevoListId('climate', 5);
    await deps.getLists();
    expect(get).toHaveBeenCalledTimes(2);
  });
});
