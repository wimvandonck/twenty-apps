import { RestApiClientError, type RestApiClient } from 'twenty-client-sdk/rest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createMemoryRecordStore } from 'src/twenty-client/__tests__/memory-record-store';
import { createRecordStore } from 'src/twenty-client/create-record-store';
import { fetchChanges } from 'src/twenty-client/fetch-changes';
import { completePendingConsents, fetchUnsentConsents } from 'src/twenty-client/fetch-pending-consents';
import { type AppConfig } from 'src/types/app-config';
import { type PreferenceData } from 'src/types/preference-data';
import { type RecordStore } from 'src/types/record-store';
import { applyPreferences } from 'src/utils/apply-preferences.util';
import { backfillPreferenceLinks } from 'src/utils/backfill-preference-links.util';
import { buildPreferenceGroups } from 'src/utils/build-preference-groups.util';
import { confirmSubmission } from 'src/utils/confirm-submission.util';
import { deriveStatus } from 'src/utils/derive-status.util';
import { getPublicMessages } from 'src/utils/get-public-messages.util';
import { htmlResponse } from 'src/utils/html-response.util';
import { parsePostedForm } from 'src/utils/parse-posted-form.util';
import { readAppConfigOrNull } from 'src/utils/read-app-config.util';
import { recordChanges } from 'src/utils/record-changes.util';
import { renderConfirmationEmail } from 'src/utils/render-confirmation-email.util';
import { renderPreferencesHtml } from 'src/utils/render-preferences-html.util';
import { savePreferences } from 'src/utils/save-preferences.util';
import { signToken } from 'src/utils/sign-token.util';

const NOW = Date.parse('2027-01-01T10:00:00.000Z');
const MINUTE = 60_000;
const config: AppConfig = {
  signingSecret: 'secret',
  brevoApiKey: null,
  senderEmail: '',
  senderName: '',
  organizationName: 'Vzw',
  publicBaseUrl: 'https://crm.test',
};
const withBrevo: AppConfig = { ...config, brevoApiKey: 'key', senderEmail: 'info@example.org', senderName: 'Vzw' };

const seed = () =>
  createMemoryRecordStore({
    people: [{ id: 'ann', name: { firstName: 'Ann', lastName: 'P' }, emails: { primaryEmail: 'ann@example.org' } }],
    emailTypes: [{ id: 'news', name: 'Nieuwsbrief', description: '', isActive: true }],
  });

const request = (action: 'REQUESTED' | 'GRANTED' | 'WITHDRAWN') => ({
  personId: 'ann',
  changes: [{ emailTypeId: 'news', action, source: 'FORM' as const }],
});

const tokenOf = (url: unknown) => new URL(String(url)).searchParams.get('token') ?? '';

const stubBrevo = () => {
  const fetchMock = vi.fn(async () => new Response('{}', { status: 201 }));

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a granted consent under repeated form submissions (audit #1)', () => {
  it('stays granted and sends no mail, however many requests follow the grant', async () => {
    const fetchMock = stubBrevo();
    const { store, tables } = seed();

    await recordChanges(store, withBrevo, request('GRANTED'), {}, NOW);

    for (let index = 1; index <= 201; index += 1) {
      await recordChanges(store, withBrevo, request('REQUESTED'), {}, NOW + index * 1000);
    }

    expect(tables.consents[0].status).toBe('GRANTED');
    expect(tables.consentChanges).toHaveLength(202);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still lets a withdrawal older than 200 requests count', async () => {
    const { store, tables } = seed();

    await recordChanges(store, config, request('GRANTED'), {}, NOW);
    await recordChanges(store, config, request('WITHDRAWN'), {}, NOW + 500);

    for (let index = 1; index <= 201; index += 1) {
      await recordChanges(store, config, request('REQUESTED'), {}, NOW + index * 1000);
    }

    expect(tables.consents[0].status).toBe('PENDING');
  });
});

describe('confirmation mail cooldown (audit #2)', () => {
  it('sends one mail and keeps the link while requests repeat within 15 minutes', async () => {
    const fetchMock = stubBrevo();
    const { store, tables } = seed();

    await recordChanges(store, withBrevo, request('REQUESTED'), {}, NOW);
    const firstLink = tables.consents[0].confirmationUrl;

    for (let index = 1; index <= 24; index += 1) {
      const result = await recordChanges(store, withBrevo, request('REQUESTED'), {}, NOW + index * 1000);

      expect(result.confirmation).toEqual({ sent: false, retry: false, reason: 'recently-sent' });
    }

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(tables.consents[0].confirmationUrl).toBe(firstLink);
    expect(tables.consents[0].confirmationSentAt).toBe(new Date(NOW).toISOString());
    expect(tables.consentChanges).toHaveLength(25);
  });

  it('sends again once the cooldown has passed', async () => {
    const fetchMock = stubBrevo();
    const { store, tables } = seed();

    await recordChanges(store, withBrevo, request('REQUESTED'), {}, NOW);
    const firstLink = tables.consents[0].confirmationUrl;

    await recordChanges(store, withBrevo, request('REQUESTED'), {}, NOW + 16 * MINUTE);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(tables.consents[0].confirmationUrl).not.toBe(firstLink);
  });

  it('sends again at once when the first mail did not go out', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 500 }));

    vi.stubGlobal('fetch', fetchMock);
    const { store } = seed();

    await recordChanges(store, withBrevo, request('REQUESTED'), {}, NOW);
    await recordChanges(store, withBrevo, request('REQUESTED'), {}, NOW + 1000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the link without Brevo too, so a workflow on the link sends one mail', async () => {
    const { store, tables } = seed();

    await recordChanges(store, config, request('REQUESTED'), {}, NOW);
    const firstLink = tables.consents[0].confirmationUrl;

    await recordChanges(store, config, request('REQUESTED'), {}, NOW + MINUTE);
    expect(tables.consents[0].confirmationUrl).toBe(firstLink);

    await recordChanges(store, config, request('REQUESTED'), {}, NOW + 16 * MINUTE);
    expect(tables.consents[0].confirmationUrl).not.toBe(firstLink);
  });

  it('lets the first link confirm after a repeated request', async () => {
    const { store, tables } = seed();

    await recordChanges(store, config, request('REQUESTED'), {}, NOW);
    const firstToken = tokenOf(tables.consents[0].confirmationUrl);

    await recordChanges(store, config, request('REQUESTED'), {}, NOW + MINUTE);

    expect(await confirmSubmission(store, config, firstToken, {}, NOW + 2 * MINUTE)).toMatchObject({ ok: true });
    expect(tables.consents[0].status).toBe('GRANTED');
  });
});

describe('findOne over REST (audit #3)', () => {
  const clientThatFails = (status: number) =>
    ({
      get: async () => {
        throw new RestApiClientError(`HTTP ${status}`, { status });
      },
    }) as unknown as RestApiClient;

  it('reads a 404 as a record that does not exist', async () => {
    expect(await createRecordStore(clientThatFails(404)).findOne('people', 'gone')).toBeNull();
  });

  it('does not mistake a rate limit or a server error for a missing record', async () => {
    await expect(createRecordStore(clientThatFails(429)).findOne('people', 'ann')).rejects.toMatchObject({ status: 429 });
    await expect(createRecordStore(clientThatFails(503)).findOne('people', 'ann')).rejects.toMatchObject({ status: 503 });
  });
});

describe('a change without a date (audit #4)', () => {
  it('counts from the moment it was created', async () => {
    const { store } = createMemoryRecordStore({
      consentChanges: [
        { id: 'ch1', consentId: 'c1', action: 'GRANTED', occurredAt: '2027-01-01T09:00:00.000Z', createdAt: '2027-01-01T09:00:00.000Z' },
        { id: 'ch2', consentId: 'c1', action: 'WITHDRAWN', occurredAt: null, createdAt: '2027-01-02T09:00:00.000Z' },
      ],
    });
    const changes = await fetchChanges(store, 'c1');

    expect(changes.map((change) => change.id)).toEqual(['ch1', 'ch2']);
    expect(deriveStatus(changes.map((change) => change.action))).toBe('WITHDRAWN');
  });
});

describe('confirmation links are used up (audit #5)', () => {
  it('refuses an old link for a request made after a withdrawal', async () => {
    const { store, tables } = seed();

    await recordChanges(store, config, request('REQUESTED'), {}, NOW);
    const oldToken = tokenOf(tables.consents[0].confirmationUrl);

    expect(await confirmSubmission(store, config, oldToken, {}, NOW + 1000)).toMatchObject({ ok: true });
    await recordChanges(store, config, request('WITHDRAWN'), {}, NOW + 2000);
    await recordChanges(store, config, request('REQUESTED'), {}, NOW + 3000);

    expect(await confirmSubmission(store, config, oldToken, {}, NOW + 4000)).toEqual({ ok: false });
    expect(tables.consents[0].status).toBe('PENDING');
    expect(tables.consentChanges.filter((change) => change.action === 'CONFIRMED')).toHaveLength(1);
  });

  it('does not report a confirmation when nothing was confirmed', async () => {
    const { store, tables } = seed();

    await recordChanges(store, config, request('REQUESTED'), {}, NOW);
    const token = tokenOf(tables.consents[0].confirmationUrl);

    await recordChanges(store, config, request('WITHDRAWN'), {}, NOW + 1000);

    expect(await confirmSubmission(store, config, token, {}, NOW + 2000)).toEqual({ ok: false });
  });
});

describe('saving a preferences page that is out of date (audit #6)', () => {
  const data: PreferenceData = {
    firstName: 'Ann',
    emailTypes: [
      { id: 'news', name: 'Nieuwsbrief', description: '', status: 'GRANTED' },
      { id: 'events', name: 'Uitnodigingen', description: '', status: 'GRANTED' },
      { id: 'later', name: 'Later toegevoegd', description: '', status: 'GRANTED' },
    ],
    lists: [
      { id: 'climate', name: 'Klimaat', requiredEmailTypeId: 'news', isMember: false },
      { id: 'walks', name: 'Wandelingen', requiredEmailTypeId: 'news', isMember: true },
      { id: 'trips', name: 'Uitstappen', requiredEmailTypeId: 'events', isMember: true },
      { id: 'misc', name: 'Varia', requiredEmailTypeId: null, isMember: true },
    ],
  };

  it('changes only what the person changed on the page they saw', () => {
    // The page showed events off and climate on; both changed elsewhere since.
    // Its box for trips, under events, was disabled and posted nothing.
    const shown = { emailTypes: { news: true, events: false }, lists: { climate: true, walks: true, trips: true } };

    expect(applyPreferences(data, { grantedEmailTypeIds: ['news'], memberListIds: ['climate', 'walks'], shown })).toEqual({
      changes: [],
      memberships: [],
    });
    expect(applyPreferences(data, { grantedEmailTypeIds: ['news'], memberListIds: ['climate'], shown })).toEqual({
      changes: [],
      memberships: [{ listId: 'walks', isMember: false }],
    });
    expect(applyPreferences(data, { grantedEmailTypeIds: [], memberListIds: [], shown })).toEqual({
      changes: [{ emailTypeId: 'news', action: 'WITHDRAWN' }],
      memberships: [{ listId: 'walks', isMember: false }],
    });
  });

  it('renders what it shows as hidden fields and leaves list boxes enabled without JavaScript', () => {
    const { messages } = getPublicMessages('en', undefined);
    const html = renderPreferencesHtml({
      messages,
      locale: 'en',
      organizationName: 'Vzw',
      firstName: 'Ann',
      groups: buildPreferenceGroups({ ...data, emailTypes: [data.emailTypes[0], { ...data.emailTypes[1], status: 'WITHDRAWN' }] }),
      token: 't',
      saved: false,
    });

    expect(html).toContain('<input type="hidden" name="shownConsent" value="on:news">');
    expect(html).toContain('<input type="hidden" name="shownConsent" value="off:events">');
    expect(html).toContain('<input type="hidden" name="shownList" value="off:climate">');
    expect(html).toContain('<input type="hidden" name="shownList" value="on:trips">');
    expect(html).not.toMatch(/<input type="checkbox"[^>]*name="list"[^>]*disabled/);
  });

  it('reads the shown state from the posted form', () => {
    expect(
      parsePostedForm({
        body: 'token=t&consent=news&shownConsent=on%3Anews&shownConsent=off%3Aevents&shownList=on%3Awalks',
        isBase64Encoded: false,
      }),
    ).toEqual({
      token: 't',
      consent: ['news'],
      list: [],
      shown: { emailTypes: { news: true, events: false }, lists: { walks: true } },
    });
  });

  it('keeps a membership the page showed checked when a consent is switched on without JavaScript', async () => {
    const { store, tables } = createMemoryRecordStore({
      people: [{ id: 'ann', name: { firstName: 'Ann' } }],
      emailTypes: [{ id: 'news', name: 'Nieuwsbrief', description: '', isActive: true }],
      messageLists: [{ id: 'climate', name: 'Klimaat', showOnPreferencePage: true, requiredEmailTypeId: 'news' }],
      messageListMembers: [{ id: 'm1', listId: 'climate', personId: 'ann' }],
    });
    const posted = parsePostedForm({
      // What a browser posts for the rendered page after ticking the consent.
      body: 'token=' + signToken({ kind: 'preferences', personId: 'ann' }, 'secret') + '&consent=news&list=climate&shownConsent=off%3Anews&shownList=on%3Aclimate',
      isBase64Encoded: false,
    });

    expect((await savePreferences(store, config, posted, {}, NOW)).ok).toBe(true);
    expect(tables.consents[0].status).toBe('GRANTED');
    expect(tables.messageListMembers).toHaveLength(1);
  });
});

describe('the hourly run (audit #7)', () => {
  it('fills in at most the given number of preference links', async () => {
    const { store, tables } = createMemoryRecordStore({
      people: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }],
    });

    expect(await backfillPreferenceLinks(store, config, 2)).toBe(2);
    expect(tables.people.filter((person) => person.preferencesUrl)).toHaveLength(2);
  });

  it('reads the details of pending consents at most ten calls at a time', async () => {
    const { store } = createMemoryRecordStore({
      people: [{ id: 'ann', emails: { primaryEmail: 'ann@example.org' } }],
      emailTypes: [{ id: 'news', name: 'Nieuwsbrief' }],
      consents: Array.from({ length: 40 }, (_, index) => ({ id: `c${index}`, personId: 'ann', emailTypeId: 'news', status: 'PENDING' })),
    });
    let inFlight = 0;
    let most = 0;
    const slow =
      <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;

        return call(...args);
      };
    const slowStore: RecordStore = { ...store, find: slow(store.find), findOne: slow(store.findOne) };

    expect(await completePendingConsents(slowStore, await fetchUnsentConsents(slowStore))).toHaveLength(40);
    expect(most).toBeLessThanOrEqual(10);
  });
});

describe('public page headers (audit #8)', () => {
  it('allow only what the pages use', () => {
    const headers = (htmlResponse(200, '<p>x</p>') as unknown as { headers: Record<string, string> }).headers;

    expect(headers['content-security-policy']).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
  });
});

describe('the first name in the confirmation mail (audit #9)', () => {
  const input = {
    organizationName: 'Vzw',
    emailTypeNames: ['Nieuwsbrief'],
    confirmationUrl: 'https://x.test/s/consents/confirm?token=abc.def',
    locale: 'en' as const,
  };

  it('is cut off at 40 characters', () => {
    const email = renderConfirmationEmail({ ...input, firstName: 'A'.repeat(60) });

    expect(email.text).toContain(`Hello ${'A'.repeat(40)},`);
    expect(email.text).not.toContain('A'.repeat(41));
    expect(email.html).not.toContain('A'.repeat(41));
  });

  it('is left out when it looks like a link', () => {
    for (const firstName of ['Win at evil.example', 'see www.evil', 'http://evil', 'a/b']) {
      const email = renderConfirmationEmail({ ...input, firstName });

      expect(email.text.startsWith('Hello,\n')).toBe(true);
      expect(email.html).not.toContain('evil');
    }
  });
});

describe('the signing secret (audit #10)', () => {
  it('keeps working when shorter than 32 characters, so links already sent stay valid', () => {
    expect(readAppConfigOrNull({ CONSENT_SIGNING_SECRET: 'x'.repeat(31) })?.signingSecret).toBe('x'.repeat(31));
    expect(readAppConfigOrNull({ CONSENT_SIGNING_SECRET: ' ' })).toBeNull();
    expect(readAppConfigOrNull({ CONSENT_SIGNING_SECRET: 'x'.repeat(32) })?.signingSecret).toBe('x'.repeat(32));
  });
});
