import { afterEach, describe, expect, it, vi } from 'vitest';

import { BACKFILL_LINKS_PER_RUN } from 'src/constants/hourly-run';
import { createMemoryRecordStore } from 'src/twenty-client/__tests__/memory-record-store';
import { type AppConfig } from 'src/types/app-config';
import { type RecordStore } from 'src/types/record-store';
import { createMemo } from 'src/utils/__tests__/create-memo';
import { buildPreferencesUrl } from 'src/utils/build-preferences-url.util';
import { getPublicMessages } from 'src/utils/get-public-messages.util';
import { htmlResponse } from 'src/utils/html-response.util';
import { mapWithConcurrency } from 'src/utils/map-with-concurrency.util';
import { respondOrTemporaryError } from 'src/utils/respond-or-temporary-error.util';
import { runHourlyTasks } from 'src/utils/run-hourly-tasks.util';

const NOW = Date.parse('2027-01-01T10:00:00.000Z');
const config: AppConfig = {
  signingSecret: 'secret',
  brevoApiKey: 'key',
  senderEmail: 'info@example.org',
  senderName: 'Vzw',
  organizationName: 'Vzw',
  publicBaseUrl: 'https://crm.test',
};

const options = { stopAt: NOW + 1000, clock: () => NOW };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('runHourlyTasks (audit #7, and the retry after audit #2)', () => {
  const seed = () =>
    createMemoryRecordStore({
      people: [
        { id: 'ann', name: { firstName: 'Ann' }, emails: { primaryEmail: 'ann@example.org' }, preferencesUrl: buildPreferencesUrl('https://crm.test', 'ann', 'secret') },
        ...Array.from({ length: BACKFILL_LINKS_PER_RUN + 50 }, (_, index) => ({ id: `p${index}` })),
      ],
      emailTypes: [{ id: 'news', name: 'Nieuwsbrief' }],
      consents: [{ id: 'c1', personId: 'ann', emailTypeId: 'news', status: 'PENDING', confirmationUrl: 'u', confirmationSentAt: null }],
      consentChanges: [
        { id: 'ch1', consentId: 'c1', action: 'REQUESTED', submissionId: 'sub-1', occurredAt: '2027-01-01T09:00:00.000Z' },
      ],
    });

  it('sends the waiting mails before it fills in a capped number of links', async () => {
    const order: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        order.push('mail');

        return new Response('{}', { status: 201 });
      }),
    );
    const { store, tables } = seed();
    const recording: RecordStore = {
      ...store,
      update: async (name, id, data) => {
        if (name === 'people') {
          order.push('link');
        }

        return store.update(name, id, data);
      },
    };

    expect(await runHourlyTasks(recording, createMemo(), config, NOW, options)).toEqual({ corrected: 0, failed: [], left: 0, linked: BACKFILL_LINKS_PER_RUN, retried: 1, sent: 1 });
    expect(order[0]).toBe('mail');
    expect(order.filter((entry) => entry === 'link')).toHaveLength(BACKFILL_LINKS_PER_RUN);
    expect(tables.consents[0].confirmationSentAt).toBe(new Date(NOW).toISOString());
  });

  it('fills in links without Brevo', async () => {
    const { store } = seed();

    expect(await runHourlyTasks(store, createMemo(), { ...config, brevoApiKey: null }, NOW, options)).toEqual({ corrected: 0, failed: [], left: 0, linked: BACKFILL_LINKS_PER_RUN, retried: 0, sent: 0 });
  });
});

describe('mapWithConcurrency', () => {
  it('keeps the order of the results', async () => {
    expect(await mapWithConcurrency([3, 1, 2], 2, async (value) => value * 2)).toEqual([6, 2, 4]);
    expect(await mapWithConcurrency([], 2, async (value) => value)).toEqual([]);
  });
});

describe('respondOrTemporaryError (audit #3)', () => {
  const { messages } = getPublicMessages('nl', undefined);
  const parts = (response: unknown) => response as { status: number; body: string };

  it('passes the page on when all goes well', async () => {
    const page = htmlResponse(200, '<p>ok</p>');

    expect(await respondOrTemporaryError(messages, 'nl', async () => page)).toBe(page);
  });

  it('answers 503 with a page that asks to try again, without the cause', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await respondOrTemporaryError(messages, 'nl', async () => {
      throw new Error('HTTP 429 from https://crm.internal/rest/people/ann');
    });

    expect(parts(response).status).toBe(503);
    expect(JSON.stringify(response)).not.toContain('crm.internal');
    expect(JSON.stringify(response)).toContain('Probeer het over enkele minuten opnieuw.');
  });
});
