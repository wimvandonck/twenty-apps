import { type ShownPreferences } from 'src/types/shown-preferences';

export type PostedForm = { token: string; consent: string[]; list: string[]; shown?: ShownPreferences };

type FormEvent = { body: unknown; rawBody?: string; isBase64Encoded: boolean };

const toList = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]).filter(
    (entry): entry is string => typeof entry === 'string',
  );

// "on:<id>" and "off:<id>" entries as a state per id.
const toStates = (entries: string[]): Record<string, boolean> =>
  Object.fromEntries(
    entries
      .filter((entry) => entry.startsWith('on:') || entry.startsWith('off:'))
      .map((entry) => [entry.slice(entry.indexOf(':') + 1), entry.startsWith('on:')]),
  );

const toForm = (token: string, consent: string[], list: string[], shownConsent: string[], shownList: string[]): PostedForm => ({
  token,
  consent,
  list,
  // A page from before the shown state was added posts none.
  ...(shownConsent.length > 0 || shownList.length > 0
    ? { shown: { emailTypes: toStates(shownConsent), lists: toStates(shownList) } }
    : {}),
});

// The fields of a posted HTML form, whether Twenty hands the body over as
// text, base64 or an already parsed object.
export const parsePostedForm = (event: FormEvent): PostedForm => {
  if (typeof event.body === 'object' && event.body !== null) {
    const body = event.body as Record<string, unknown>;

    return toForm(
      toList(body.token)[0] ?? '',
      toList(body.consent),
      toList(body.list),
      toList(body.shownConsent),
      toList(body.shownList),
    );
  }

  const raw =
    typeof event.body === 'string'
      ? event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf8')
        : event.body
      : (event.rawBody ?? '');
  const params = new URLSearchParams(raw);

  return toForm(
    params.get('token') ?? '',
    params.getAll('consent'),
    params.getAll('list'),
    params.getAll('shownConsent'),
    params.getAll('shownList'),
  );
};
