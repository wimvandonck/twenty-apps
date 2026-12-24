import { RestApiClient } from 'twenty-client-sdk/rest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTwentyApi } from 'src/twenty-client/create-twenty-api';
import { recalculateSegment } from 'src/utils/recalculate-segment.util';

const PEOPLE = Array.from({ length: 500 }, (_, index) => `person-${String(index).padStart(3, '0')}`);

// A Twenty that allows a number of requests per minute, behind the real client.
const createWorld = (mode: 'DYNAMIC' | 'STATIC', { perMinute = 100, before = [] as string[] } = {}) => {
  const members = new Set<string>();
  const deletes: string[] = [];
  const segment: Record<string, unknown> = {
    id: 'a',
    name: 'A',
    mode,
    definition: { match: 'ALL', conditions: [{ type: 'property', filter: { city: { eq: 'Gent' } } }] },
    listId: 'list',
    matchedPersonIds: before,
    lastCalculatedAt: null,
  };
  let time = 0;
  let minute = 0;
  let left = perMinute;
  let refusedBatches = 0;
  let brokenWrites = 0;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchMock = async (input: string | URL | Request, init?: RequestInit) => {
    if (Math.floor(time / 60_000) !== minute) {
      minute = Math.floor(time / 60_000);
      left = perMinute;
    }

    time += 100;
    left -= 1;

    const url = String(input);

    if (left < 0) {
      return url.endsWith('/graphql') ? json({ errors: [{ message: 'Rate limit exceeded for apiKey: 100 requests per 60s.' }] }) : json({}, 429);
    }

    const body = init?.body ? JSON.parse(String(init.body)) : {};

    if (url.endsWith('/metadata')) {
      const names = [['person', 'people'], ['messageListMember', 'messageListMembers'], ['segment', 'segments']];

      return json({ data: { objects: { edges: names.map(([nameSingular, namePlural]) => ({ node: { nameSingular, namePlural } })) } } });
    }

    if (url.endsWith('/graphql')) {
      const query = String(body.query);

      if (query.includes('messageList(filter')) return json({ data: { messageList: { requiredEmailTypeId: null } } });
      if (query.includes('segment(filter')) return json({ data: { segment } });

      const nodes = query.includes('page: people')
        ? PEOPLE.map((id) => ({ id }))
        : query.includes('page: messageListMembers')
          ? [...members].map((personId) => ({ id: `member-${personId}`, personId }))
          : [];

      return json({ data: { page: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } });
    }

    if (url.includes('messageListMembers') && init?.method === 'POST' && brokenWrites > 0) {
      brokenWrites -= 1;

      return json({}, 503);
    }

    if (url.includes('/rest/batch/')) {
      if (refusedBatches > 0) {
        refusedBatches -= 1;

        return json({ messages: ['A duplicate entry was detected'] }, 400);
      }

      (body as Array<{ personId: string }>).forEach(({ personId }) => members.add(personId));

      return json({}, 201);
    }

    if (init?.method === 'DELETE') {
      deletes.push(url);

      return json({});
    }

    if (url.includes('messageListMembers')) {
      members.add(body.personId);

      return json({}, 201);
    }

    Object.assign(segment, body);

    return json({});
  };
  const run = (options: { isNewList?: boolean; isContinuing?: boolean; stopWorkAfter?: number; stopWaitingAfter?: number } = {}) =>
    recalculateSegment(
      createTwentyApi(new RestApiClient({ baseUrl: 'https://crm.test', token: 't', fetch: fetchMock as typeof fetch }), {
        stopWaitingAt: time + (options.stopWaitingAfter ?? 285_000),
        clock: () => time,
        sleep: async (ms) => void (time += ms),
      }),
      'a',
      new Date(),
      { isNewList: options.isNewList, isContinuing: options.isContinuing, stopWorkAt: time + (options.stopWorkAfter ?? 230_000), clock: () => time },
    );

  return { members, deletes, segment, run, refuseBatches: (count: number) => (refusedBatches = count), breakWrites: (count: number) => (brokenWrites = count) };
};

describe('a segment that meets the rate limit of Twenty', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('fills a new list with everyone in one run', async () => {
    const world = createWorld('DYNAMIC', { perMinute: 12, before: PEOPLE });

    expect(await world.run({ isNewList: true })).toMatchObject({ added: 500, failed: 0, waiting: 0 });
    expect(world.members.size).toBe(500);
  });

  it('goes on in the next run when time is up, also on a new list', async () => {
    const world = createWorld('DYNAMIC', { perMinute: 9, before: PEOPLE });

    await world.run({ isNewList: true, stopWorkAfter: 500, stopWaitingAfter: 70_000 });
    expect(world.members.size).toBeLessThan(500);
    expect(world.segment.lastResult).toMatch(/follow in the next run/);

    for (let run = 0; run < 5; run += 1) await world.run();

    expect(world.members.size).toBe(500);
    expect(world.segment.matchedPersonIds).toMatchObject({ listId: 'list', personIds: { length: 500 } });
  });

  it('leaves a static segment without a date until everyone is on the list', async () => {
    const world = createWorld('STATIC');

    await world.run({ stopWorkAfter: 800 });
    expect(world.members.size).toBeLessThan(500);
    expect(world.segment.lastCalculatedAt).toBeNull();

    await world.run();
    expect(world.members.size).toBe(500);
    expect(world.segment.lastCalculatedAt).toEqual(expect.any(String));
  });

  it('does not put back someone who left between two runs of a static segment', async () => {
    const world = createWorld('STATIC');

    await world.run({ stopWorkAfter: 800 });

    const [left] = [...world.members];

    world.members.delete(left);
    await world.run({ isContinuing: true });
    expect(world.members.size).toBe(499);
    expect(world.members.has(left)).toBe(false);

    await world.run();
    expect(world.members.size).toBe(500);
  });

  it('keeps a static segment unfinished while Twenty cannot be written', async () => {
    const world = createWorld('STATIC', { perMinute: 10_000 });

    world.breakWrites(30);
    expect(await world.run()).toMatchObject({ failed: 0, waiting: 29 });
    expect(world.segment.lastCalculatedAt).toBeNull();

    await world.run({ isContinuing: true });
    expect(world.members.size).toBe(500);
    expect(world.segment.lastCalculatedAt).toEqual(expect.any(String));
  });

  it('takes a segment up again when every request was refused', async () => {
    const world = createWorld('STATIC', { perMinute: 2 });

    await world.run({ stopWaitingAfter: 0 });
    expect(world.segment.lastCalculatedAt).toBeNull();
  });

  it('adds people one by one when a batch is refused', async () => {
    const world = createWorld('DYNAMIC');

    world.refuseBatches(1);

    expect(await world.run()).toMatchObject({ added: 500, failed: 0 });
    expect(world.members.size).toBe(500);
  });

  it('removes a member into the trash, as the app is allowed to', async () => {
    const world = createWorld('DYNAMIC', { before: ['gone'] });

    world.members.add('gone');
    await world.run();

    expect(world.deletes).toEqual(['https://crm.test/rest/messageListMembers/member-gone?soft_delete=true']);
  });
});
