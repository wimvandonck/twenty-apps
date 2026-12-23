import { describe, expect, it } from 'vitest';
import { RestApiClientError } from 'twenty-client-sdk/rest';

import { hasListChanged } from 'src/utils/has-list-changed.util';
import { isDuplicateError } from 'src/utils/is-duplicate-error.util';
import { readStoredDefinition } from 'src/utils/read-stored-definition.util';

describe('hasListChanged', () => {
  it('compares the list before and after the update', () => {
    expect(hasListChanged({ updatedFields: ['listId'], before: { listId: 'old' }, after: { listId: 'new' } })).toBe(true);
    expect(hasListChanged({ updatedFields: ['definition'], before: { listId: 'same' }, after: { listId: 'same' } })).toBe(false);
  });

  it('goes by the updated fields when the event leaves the list out', () => {
    expect(hasListChanged({ updatedFields: ['listId', 'mode'] })).toBe(true);
    expect(hasListChanged({ updatedFields: ['mode'] })).toBe(false);
    expect(hasListChanged({})).toBe(false);
  });
});

describe('isDuplicateError', () => {
  it('recognizes a record that exists already, from the message or the response', () => {
    expect(isDuplicateError(new Error('duplicate key value violates unique constraint "IDX_UNIQUE_x"'))).toBe(true);
    expect(
      isDuplicateError(
        new RestApiClientError('Request failed with status 400 Bad Request', {
          status: 400,
          body: { messages: ['A duplicate entry was detected'] },
        }),
      ),
    ).toBe(true);
  });

  it('leaves other errors alone', () => {
    expect(isDuplicateError(new RestApiClientError('Request failed with status 500', { status: 500, body: 'oops' }))).toBe(false);
    expect(isDuplicateError('duplicate')).toBe(false);
  });
});

describe('readStoredDefinition', () => {
  it('reads a valid definition and starts empty without one', () => {
    const definition = { match: 'ANY', conditions: [{ type: 'list', listId: 'x' }] };

    expect(readStoredDefinition(definition)).toEqual({ definition, error: null });
    expect(readStoredDefinition(null)).toEqual({ definition: { match: 'ALL', conditions: [] }, error: null });
    expect(readStoredDefinition('')).toEqual({ definition: { match: 'ALL', conditions: [] }, error: null });
  });

  it('says what is wrong with a definition it cannot read', () => {
    expect(readStoredDefinition({ match: 'ALL', conditions: [{ type: 'sql' }] })).toEqual({
      definition: { match: 'ALL', conditions: [] },
      error: 'Condition 1: unknown condition type "sql"',
    });
    expect(readStoredDefinition('{').error).not.toBeNull();
  });
});
