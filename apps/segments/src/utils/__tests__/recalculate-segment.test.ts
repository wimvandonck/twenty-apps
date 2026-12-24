import { RetryableLogicFunctionError } from 'twenty-sdk/logic-function';
import { describe, expect, it, vi } from 'vitest';

import { type SegmentRecord, type TwentyApi } from 'src/twenty-client/create-twenty-api';
import { recalculateSegment } from 'src/utils/recalculate-segment.util';
import { retryWhenTransient } from 'src/utils/retry-when-transient.util';

const NOW = new Date('2026-11-14T12:00:00Z');

type Setup = {
  segment?: Partial<SegmentRecord>;
  matching: string[];
  members: string[];
  siblingMatches?: string[];
};

const createApi = ({ segment, matching, members, siblingMatches = [] }: Setup) => {
  const api = {
    deps: { findPersonIds: async () => matching },
    fetchSegment: vi.fn(async () => ({
      id: 'a',
      name: 'A',
      mode: 'DYNAMIC',
      definition: { match: 'ALL', conditions: [{ type: 'property', filter: { city: { eq: 'Gent' } } }] },
      listId: 'list',
      matchedPersonIds: [],
      ...segment,
    })),
    fetchListMembers: vi.fn(async () => members.map((personId) => ({ id: `member-${personId}`, personId }))),
    fetchSiblingMatchedPersonIds: vi.fn(async () => new Set(siblingMatches)),
    fetchRequiredEmailTypeId: vi.fn(async () => null),
    fetchConsentedPersonIds: vi.fn(async () => new Set<string>()),
    addListMembers: vi.fn(async (_listId: string, _personIds: string[]) => undefined),
    addListMember: vi.fn(async () => undefined),
    removeListMember: vi.fn(async () => undefined),
    updateSegment: vi.fn(async (_id: string, _data: Record<string, unknown>) => undefined),
  };

  return api as typeof api & TwentyApi;
};

const saved = (api: ReturnType<typeof createApi>) => api.updateSegment.mock.calls.slice(-1)[0]?.[1];

describe('recalculateSegment', () => {
  it('adds new matches, removes people who no longer match and remembers who matched', async () => {
    const api = createApi({ segment: { matchedPersonIds: ['an', 'bram'] }, matching: ['an', 'charlotte'], members: ['an', 'bram'] });

    expect(await recalculateSegment(api, 'a', NOW)).toMatchObject({ matched: 2, added: 1, removed: 1 });
    expect(api.addListMembers).toHaveBeenCalledWith('list', ['charlotte']);
    expect(api.removeListMember).toHaveBeenCalledWith('member-bram');
    expect(saved(api)).toMatchObject({ lastResult: '1 joined, 1 left', matchedPersonIds: { listId: 'list', personIds: ['an', 'charlotte'] } });
  });

  it('keeps someone who no longer matches but still matches another dynamic segment of the same list', async () => {
    const api = createApi({
      segment: { matchedPersonIds: ['an', 'bram'] },
      matching: ['an'],
      members: ['an', 'bram'],
      siblingMatches: ['bram'],
    });

    expect(await recalculateSegment(api, 'a', NOW)).toMatchObject({ removed: 0 });
    expect(api.fetchSiblingMatchedPersonIds).toHaveBeenCalledWith('list', 'a');
    expect(api.removeListMember).not.toHaveBeenCalled();
    expect(saved(api)).toMatchObject({ lastResult: '0 joined, 0 left', matchedPersonIds: { listId: 'list', personIds: ['an'] } });
  });

  it('fills a new list with everyone who matches, also people who matched before', async () => {
    const api = createApi({ segment: { matchedPersonIds: ['an', 'bram'] }, matching: ['an', 'bram'], members: [] });

    expect(await recalculateSegment(api, 'a', NOW, { isNewList: true })).toMatchObject({ added: 2, removed: 0 });
    expect(api.addListMembers).toHaveBeenCalledWith('list', ['an', 'bram']);
  });

  it('does not take people off a new list because they matched on the old one', async () => {
    const api = createApi({ segment: { matchedPersonIds: ['an', 'bram'] }, matching: ['an'], members: ['bram'] });

    await recalculateSegment(api, 'a', NOW, { isNewList: true });

    expect(api.removeListMember).not.toHaveBeenCalled();
  });

  it('goes on after a failed add and tries that person again next time', async () => {
    const api = createApi({ matching: ['an', 'bram', 'charlotte'], members: [] });

    api.addListMembers.mockRejectedValueOnce(new Error('One of them exists already'));
    api.addListMember.mockRejectedValueOnce(new Error('Twenty is busy'));

    expect(await recalculateSegment(api, 'a', NOW)).toMatchObject({ added: 2, failed: 1 });
    expect(api.addListMember).toHaveBeenCalledTimes(3);
    expect(saved(api)).toMatchObject({ lastResult: '2 joined, 0 left, 1 failed', matchedPersonIds: { listId: 'list', personIds: ['bram', 'charlotte'] } });
  });

  it('goes on after a failed removal and tries it again next time', async () => {
    const api = createApi({ segment: { matchedPersonIds: ['an', 'bram'] }, matching: [], members: ['an', 'bram'] });

    api.removeListMember.mockRejectedValueOnce(new Error('Twenty is busy'));

    expect(await recalculateSegment(api, 'a', NOW)).toMatchObject({ removed: 1, failed: 1 });
    expect(api.removeListMember).toHaveBeenCalledTimes(2);
    expect(saved(api)).toMatchObject({ lastResult: '0 joined, 1 left, 1 failed', matchedPersonIds: { listId: 'list', personIds: ['an'] } });
  });

  it('lets someone who withdrew join again after a new consent', async () => {
    const api = createApi({ segment: { matchedPersonIds: ['an', 'bram'] }, matching: ['an', 'bram'], members: ['an'] });

    api.fetchRequiredEmailTypeId.mockResolvedValue('news' as unknown as null);
    api.fetchConsentedPersonIds.mockResolvedValue(new Set(['an']));
    await recalculateSegment(api, 'a', NOW);
    expect(saved(api)).toMatchObject({ matchedPersonIds: { listId: 'list', personIds: ['an'] } });

    api.fetchConsentedPersonIds.mockResolvedValue(new Set(['an', 'bram']));
    api.fetchSegment.mockResolvedValue({ ...(await api.fetchSegment()), matchedPersonIds: ['an'] as never });
    await recalculateSegment(api, 'a', NOW);
    expect(api.addListMembers).toHaveBeenCalledWith('list', ['bram']);
  });

  it('reports the error when the result cannot be saved either', async () => {
    const api = createApi({ segment: { listId: null }, matching: [], members: [] });

    api.updateSegment.mockRejectedValue(new Error('Twenty is down'));

    expect(await recalculateSegment(api, 'a', NOW)).toEqual({ segmentId: 'a', error: 'Choose the list the members are kept in' });
  });

  it('starts over when who matched before belongs to another list', async () => {
    const segment = { listId: 'new', matchedPersonIds: { listId: 'old', personIds: ['an', 'bram'] } };
    const api = createApi({ segment, matching: ['an', 'bram'], members: [] });

    // The run after the change of list never got through; this is the next one.
    expect(await recalculateSegment(api, 'a', NOW, { isContinuing: true })).toMatchObject({ added: 2, removed: 0 });
    expect(saved(api)).toMatchObject({ matchedPersonIds: { listId: 'new', personIds: ['an', 'bram'] } });
  });

  it('still does not put back who was taken off the same list by hand', async () => {
    const segment = { matchedPersonIds: { listId: 'list', personIds: ['an', 'bram'] } };
    const api = createApi({ segment, matching: ['an', 'bram'], members: ['an'] });

    expect(await recalculateSegment(api, 'a', NOW)).toMatchObject({ added: 0, removed: 0 });
  });

  it('asks Twenty to run a change again after an outage, not after a mistake', async () => {
    const outage = createApi({ matching: [], members: [] });
    const mistake = createApi({ segment: { listId: null }, matching: [], members: [] });

    outage.fetchListMembers.mockRejectedValue(Object.assign(new Error('Bad gateway'), { status: 502 }));

    await expect(retryWhenTransient(() => recalculateSegment(outage, 'a', NOW))).rejects.toBeInstanceOf(RetryableLogicFunctionError);
    expect(await retryWhenTransient(() => recalculateSegment(mistake, 'a', NOW))).toMatchObject({
      error: 'Choose the list the members are kept in',
    });
  });
});
