import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBrevoDeps } from 'src/brevo-client/create-brevo-deps';
import { isTransientError } from 'src/utils/is-transient-error.util';
import { withBrevo } from 'src/utils/with-brevo.util';

const answer = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const stub = (run: (url: string) => Response) => {
  const mock = vi.fn(async (url: string) => run(url));

  vi.stubGlobal('fetch', mock);

  return mock;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('createBrevoDeps', () => {
  it('reads every page of contacts and skips those without an email', async () => {
    const page = Array.from({ length: 1000 }, (_, index) => ({ email: `p${index}@x.org`, listIds: [1], attributes: {} }));
    const mock = stub((url) => answer(200, { contacts: url.includes('offset=0') ? page : [{ attributes: { SMS: '1' } }] }));

    expect(await createBrevoDeps('key', 'Twenty').getContacts()).toHaveLength(1000);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('finds its folder past the first page, and takes an empty list a run left behind', async () => {
    const folders = Array.from({ length: 50 }, (_, id) => ({ id, name: `Folder ${id}` }));
    const lists = [
      { id: 7, name: 'Klimaat', uniqueSubscribers: 0 },
      { id: 8, name: 'Klimaat', uniqueSubscribers: 3 },
      { id: 9, name: 'Klimaat', uniqueSubscribers: 0 },
    ];
    const mock = stub((url) =>
      url.includes('/folders/60/lists')
        ? answer(200, { lists })
        : url.includes('/folders?')
          ? answer(200, { folders: url.includes('offset=0') ? folders : [{ id: 60, name: 'Twenty' }] })
          : answer(201, { id: 70 }),
    );
    const deps = createBrevoDeps('key', 'Twenty');

    expect(await deps.findEmptyList('Klimaat', [7])).toBe(9);
    expect(await deps.findEmptyList('Klimaat', [7, 9])).toBeNull();
    expect(await deps.createList('Klimaat')).toBe(70);
    expect(mock.mock.calls.filter(([url]) => url.includes('/folders?'))).toHaveLength(2);
  });

  it('gives nobody for an unknown contact, and fails on anything else', async () => {
    stub(() => answer(404));
    expect(await createBrevoDeps('key', 'Twenty').getContact('a+b@x.org')).toBeNull();

    stub(() => answer(429, {}, { 'x-sib-ratelimit-reset': '7' }));
    await expect(createBrevoDeps('key', 'Twenty').getContact('a@x.org')).rejects.toMatchObject({ status: 429, retryAfterSeconds: 7 });
  });
});

describe('isTransientError', () => {
  it('tells what can pass from what stays wrong', () => {
    expect(isTransientError({ status: 429 })).toBe(true);
    expect(isTransientError({ status: 502 })).toBe(true);
    expect(isTransientError(new TypeError('fetch failed'))).toBe(true);
    expect(isTransientError({ status: 400 })).toBe(false);
    expect(isTransientError(new TypeError('x is not a function'))).toBe(false);
    expect(isTransientError(null)).toBe(false);
  });
});

describe('withBrevo', () => {
  it('asks Twenty to run again after a failure that can pass, and only then', async () => {
    vi.stubEnv('BREVO_API_KEY', 'key');

    await expect(withBrevo(async () => Promise.reject(Object.assign(new Error('busy'), { status: 429 })))).rejects.toMatchObject({
      name: 'RetryableLogicFunctionError',
    });
    await expect(withBrevo(async () => Promise.reject(Object.assign(new Error('bad'), { status: 400 })))).rejects.toMatchObject({
      name: 'Error',
    });
  });
});
