import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HONEYPOT_FIELD_NAME } from 'src/constants/honeypot-field-name';
import submitForm from 'src/logic-functions/submit-form';
import { fetchPublishedForm } from 'src/twenty-client/fetch-published-form';
import { processSubmission } from 'src/utils/process-submission.util';
import { startOnlinePayment } from 'src/utils/start-online-payment.util';
import { DEFINITION } from 'src/utils/__tests__/fixtures';

vi.mock('twenty-client-sdk/rest', () => ({
  RestApiClient: class {},
  RestApiClientError: class extends Error {},
}));
vi.mock('src/twenty-client/fetch-published-form', () => ({ fetchPublishedForm: vi.fn() }));
vi.mock('src/utils/load-relation-options.util', () => ({ loadRelationOptions: vi.fn(async (definition: unknown) => definition) }));
vi.mock('src/utils/add-chosen-relations.util', () => ({ addChosenRelations: vi.fn(async (definition: unknown) => definition) }));
vi.mock('src/utils/load-picker-choices.util', () => ({ loadPickerChoices: vi.fn(async () => new Map()) }));
vi.mock('src/utils/process-submission.util', () => ({ processSubmission: vi.fn() }));
vi.mock('src/utils/start-online-payment.util', () => ({ startOnlinePayment: vi.fn(async () => null) }));

const post = async (body: Record<string, unknown>) => {
  const response = await submitForm.config.handler(
    { body, headers: {}, pathParameters: { formId: '0a7c1b4e-6f0d-4a51-9f5e-1d2c3b4a5f60' } } as never,
    {} as never,
  );

  const { status, body: text } = response as unknown as { status: number; body: string };

  return { status, body: JSON.parse(text) };
};

describe('submit-form', () => {
  beforeEach(() => {
    vi.mocked(fetchPublishedForm).mockReset().mockResolvedValue(DEFINITION);
    vi.mocked(processSubmission).mockReset().mockResolvedValue({ ok: true, paymentId: 'payment-id', totalMicros: 1 });
    vi.mocked(startOnlinePayment).mockClear();
  });

  it('answers a bot that filled the trap before reading anything from Twenty', async () => {
    expect(await post({ [HONEYPOT_FIELD_NAME]: 'spam' })).toEqual({ status: 200, body: { ok: true } });
    expect(fetchPublishedForm).not.toHaveBeenCalled();
    expect(processSubmission).not.toHaveBeenCalled();
  });

  it('passes on the language only when the form exists in it', async () => {
    await post({ language: 'nl-NL' });

    expect(vi.mocked(processSubmission).mock.calls[0][5]).toMatchObject({ language: 'nl-NL' });
    expect(vi.mocked(startOnlinePayment).mock.calls[0][3]).toBe('nl-NL');

    await post({ language: `nl-NL${'x'.repeat(5000)}` });

    expect(vi.mocked(processSubmission).mock.calls[1][5]?.language).toBeUndefined();
    expect(vi.mocked(startOnlinePayment).mock.calls[1][3]).toBeUndefined();
  });
});
