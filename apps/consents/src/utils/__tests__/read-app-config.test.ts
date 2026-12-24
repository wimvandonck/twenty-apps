import { describe, expect, it } from 'vitest';

import { readAppConfig } from 'src/utils/read-app-config.util';

// The signing secret must be at least 32 characters.
const SECRET = '0123456789abcdef0123456789abcdef';

describe('readAppConfig', () => {
  it('uses the public functions address for links', () => {
    expect(
      readAppConfig({
        CONSENT_SIGNING_SECRET: SECRET,
        TWENTY_API_URL: 'https://api.twenty.com',
        TWENTY_FUNCTIONS_URL: 'https://acme.withtwenty.com/',
      }).publicBaseUrl,
    ).toBe('https://acme.withtwenty.com');
  });

  it('falls back to the API address', () => {
    expect(readAppConfig({ CONSENT_SIGNING_SECRET: SECRET, TWENTY_API_URL: 'https://crm.example.org' }).publicBaseUrl).toBe(
      'https://crm.example.org',
    );
  });

  it('refuses to run without a signing secret', () => {
    expect(() => readAppConfig({ TWENTY_API_URL: 'https://x' })).toThrow(/CONSENT_SIGNING_SECRET/);
  });

  it('falls back to the sender name for the organization', () => {
    expect(readAppConfig({ CONSENT_SIGNING_SECRET: SECRET, SENDER_NAME: 'Vzw Groen' }).organizationName).toBe('Vzw Groen');
  });

  it('treats an empty Brevo key as none', () => {
    expect(readAppConfig({ CONSENT_SIGNING_SECRET: SECRET, BREVO_API_KEY: ' ' }).brevoApiKey).toBeNull();
  });
});
