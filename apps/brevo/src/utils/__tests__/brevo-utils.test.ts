import { describe, expect, it } from 'vitest';

import { buildContactUpsert } from 'src/utils/build-contact-upsert.util';
import { chunk } from 'src/utils/chunk.util';
import { consentAttributeName } from 'src/utils/consent-attribute-name.util';
import { isValidWebhookToken } from 'src/utils/is-valid-webhook-token.util';
import { parseUnsubscribe, parseUnsubscribes } from 'src/utils/parse-unsubscribe.util';
import { escapeLike, pickPersonByEmail } from 'src/utils/pick-person-by-email.util';
import { readBrevoConfig } from 'src/utils/read-brevo-config.util';

describe('consentAttributeName', () => {
  it('turns an email type into a Brevo attribute name', () => {
    expect(consentAttributeName('Nieuwsbrief')).toBe('CONSENT_NIEUWSBRIEF');
    expect(consentAttributeName('Uitnodigingen évènementen & acties!')).toBe('CONSENT_UITNODIGINGEN_EVENEMENTEN_ACTIES');
    expect(consentAttributeName('   ')).toBe('CONSENT_EMAIL_TYPE');
  });
});

describe('buildContactUpsert', () => {
  it('describes the contact with names, consents and lists, and updates an existing one', () => {
    expect(
      buildContactUpsert({
        email: ' Ann@Example.org ',
        firstName: 'Ann',
        lastName: 'Peeters',
        consents: { CONSENT_NIEUWSBRIEF: true },
        listIds: [7],
      }),
    ).toEqual({
      email: 'ann@example.org',
      attributes: { FIRSTNAME: 'Ann', LASTNAME: 'Peeters', CONSENT_NIEUWSBRIEF: true },
      listIds: [7],
      updateEnabled: true,
    });
  });

  it('leaves out empty names and lists', () => {
    expect(buildContactUpsert({ email: 'a@b.c', firstName: '', lastName: '', consents: {}, listIds: [] })).toEqual({
      email: 'a@b.c',
      attributes: {},
      updateEnabled: true,
    });
  });
});

describe('chunk', () => {
  it('splits a list into parts', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});

describe('parseUnsubscribe', () => {
  it('reads the email and lists of an unsubscribe event', () => {
    expect(parseUnsubscribe({ event: 'unsubscribe', email: 'Ann@Example.org', list_id: [3, 42] })).toEqual({
      email: 'ann@example.org',
      listIds: [3, 42],
    });
  });

  it('ignores other events and events without an email', () => {
    expect(parseUnsubscribe({ event: 'opened', email: 'a@b.c' })).toBeNull();
    expect(parseUnsubscribe({ event: 'unsubscribe' })).toBeNull();
    expect(parseUnsubscribe(null)).toBeNull();
  });
});

describe('parseUnsubscribes', () => {
  it('reads every unsubscribe of a batch and skips the other events', () => {
    expect(
      parseUnsubscribes([
        { event: 'unsubscribe', email: 'Ann@Example.org', list_id: [3] },
        { event: 'opened', email: 'bob@example.org' },
        { event: 'unsubscribe', email: 'cas@example.org' },
      ]),
    ).toEqual([
      { email: 'ann@example.org', listIds: [3] },
      { email: 'cas@example.org', listIds: [] },
    ]);
  });

  it('reads a single event too', () => {
    expect(parseUnsubscribes({ event: 'unsubscribe', email: 'ann@example.org' })).toEqual([{ email: 'ann@example.org', listIds: [] }]);
    expect(parseUnsubscribes({ event: 'opened', email: 'ann@example.org' })).toEqual([]);
    expect(parseUnsubscribes(null)).toEqual([]);
  });
});

describe('isValidWebhookToken', () => {
  it('accepts only the configured token', () => {
    const token = 'a-long-random-webhook-token';

    expect(isValidWebhookToken(token, token)).toBe(true);
    expect(isValidWebhookToken('a-long-random-webhook-tokeN', token)).toBe(false);
    expect(isValidWebhookToken(undefined, token)).toBe(false);
    expect(isValidWebhookToken('x', null)).toBe(false);
  });

  it('refuses a token shorter than 24 characters, even when it is the configured one', () => {
    expect(isValidWebhookToken('secret-token', 'secret-token')).toBe(false);
    expect(isValidWebhookToken('x'.repeat(23), 'x'.repeat(23))).toBe(false);
    expect(isValidWebhookToken('x'.repeat(24), 'x'.repeat(24))).toBe(true);
  });
});

describe('readBrevoConfig', () => {
  it('treats a webhook token shorter than 24 characters as not set', () => {
    expect(readBrevoConfig({ BREVO_WEBHOOK_TOKEN: 'secret-token' })).toMatchObject({ webhookToken: null, isWebhookTokenTooShort: true });
    expect(readBrevoConfig({ BREVO_WEBHOOK_TOKEN: ' a-long-random-webhook-token ' })).toMatchObject({
      webhookToken: 'a-long-random-webhook-token',
      isWebhookTokenTooShort: false,
    });
    expect(readBrevoConfig({})).toMatchObject({ apiKey: null, webhookToken: null, isWebhookTokenTooShort: false, folderName: 'Twenty' });
  });
});

describe('pickPersonByEmail', () => {
  const person = (id: string, primaryEmail: string) => ({ id, emails: { primaryEmail } });

  it('takes the one person whose email is exactly this one, whatever the case', () => {
    expect(pickPersonByEmail([person('a', 'john.doe@x.com'), person('b', 'John_Doe@x.com')], 'john_doe@X.com')).toBe('b');
  });

  it('gives nobody when no email or several match exactly', () => {
    expect(pickPersonByEmail([person('a', 'john.doe@x.com')], 'john_doe@x.com')).toBeNull();
    expect(pickPersonByEmail([person('a', 'ann@x.com'), person('b', 'ANN@x.com')], 'ann@x.com')).toBeNull();
  });

  it('escapes the wildcards of a like filter', () => {
    expect(escapeLike('a_b%c\\d')).toBe('a\\_b\\%c\\\\d');
  });
});
