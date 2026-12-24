import { describe, expect, it, vi } from 'vitest';

import { type TwentyDeps } from 'src/types/brevo-deps';
import { handleUnsubscribe, handleUnsubscribes } from 'src/utils/handle-unsubscribe.util';

type Mocked<T> = { [K in keyof T]: ReturnType<typeof vi.fn> & T[K] };

const twenty = (overrides: Partial<TwentyDeps> = {}): Mocked<TwentyDeps> =>
  ({
    findPersonIdsByEmail: vi.fn(async () => ['ann']),
    withdrawAllConsents: vi.fn(async () => undefined),
    getListsByBrevoIds: vi.fn(async () => [
      { id: 'climate', name: 'Klimaat', isSynced: true, brevoListId: 12, requiredEmailTypeId: null },
    ]),
    removeMembership: vi.fn(async () => undefined),
    ...overrides,
  }) as never;

describe('handleUnsubscribe', () => {
  it('withdraws the consents and leaves the lists the person unsubscribed from', async () => {
    const t = twenty();

    expect(await handleUnsubscribe(t, { email: 'ann@example.org', listIds: [12] })).toEqual({ handled: true });
    expect(t.withdrawAllConsents).toHaveBeenCalledWith('ann');
    expect(t.removeMembership).toHaveBeenCalledWith('climate', 'ann');
  });

  it('ignores unknown addresses', async () => {
    const t = twenty({ findPersonIdsByEmail: vi.fn(async () => []) });

    expect(await handleUnsubscribe(t, { email: 'nobody@example.org', listIds: [] })).toEqual({ handled: false });
    expect(t.withdrawAllConsents).not.toHaveBeenCalled();
  });

  it('changes nothing when several people share the address', async () => {
    const t = twenty({ findPersonIdsByEmail: vi.fn(async () => ['ann', 'bob']) });

    expect(await handleUnsubscribe(t, { email: 'home@example.org', listIds: [12] })).toEqual({ handled: false });
    expect(t.withdrawAllConsents).not.toHaveBeenCalled();
    expect(t.removeMembership).not.toHaveBeenCalled();
  });

  it('still leaves the lists when withdrawing the consents fails, and reports the failure', async () => {
    const t = twenty({ withdrawAllConsents: vi.fn(async () => Promise.reject(new Error('Consents app is down'))) });

    await expect(handleUnsubscribe(t, { email: 'ann@example.org', listIds: [12] })).rejects.toThrow('Consents app is down');
    expect(t.removeMembership).toHaveBeenCalledWith('climate', 'ann');
  });

  it('leaves the other lists when one cannot be left, and reports the failure', async () => {
    const t = twenty({
      getListsByBrevoIds: vi.fn(async () => [
        { id: 'climate', name: 'Klimaat', isSynced: true, brevoListId: 12, requiredEmailTypeId: null },
        { id: 'news', name: 'Nieuws', isSynced: true, brevoListId: 13, requiredEmailTypeId: null },
      ]),
    });

    t.removeMembership.mockRejectedValueOnce(new Error('Twenty is busy'));

    await expect(handleUnsubscribe(t, { email: 'ann@example.org', listIds: [12, 13] })).rejects.toThrow('Twenty is busy');
    expect(t.removeMembership).toHaveBeenCalledWith('news', 'ann');
  });
});

describe('handleUnsubscribes', () => {
  it('handles every event of a batch, also after one fails, and reports the failure', async () => {
    const t = twenty({ findPersonIdsByEmail: vi.fn(async (email: string) => [email.split('@')[0]]) });

    t.withdrawAllConsents.mockRejectedValueOnce(new Error('Consents app is down'));

    await expect(
      handleUnsubscribes(t, [
        { email: 'ann@example.org', listIds: [] },
        { email: 'bob@example.org', listIds: [] },
      ]),
    ).rejects.toThrow('Consents app is down');
    expect(t.withdrawAllConsents).toHaveBeenCalledWith('bob');
  });

  it('says whether anyone was found', async () => {
    expect(await handleUnsubscribes(twenty(), [{ email: 'ann@example.org', listIds: [] }])).toEqual({ handled: true });
    expect(await handleUnsubscribes(twenty(), [])).toEqual({ handled: false });
  });
});
