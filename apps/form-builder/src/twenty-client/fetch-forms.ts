import { RestApiClient } from 'twenty-client-sdk/rest';

import { type FormSummary } from 'src/types/form-summary';

type FormsResponse = {
  data: {
    forms: Array<{ id: string; name: string | null; isPublished: boolean | null; definition: unknown }>;
  };
};

type StoredForm = FormsResponse['data']['forms'][number];

const toSummary = (form: StoredForm): FormSummary => ({
  id: form.id,
  name: form.name ?? '',
  isPublished: form.isPublished === true,
  definition: form.definition,
});

// One form, also when it is not among the newest ones, or null.
export const fetchForm = async (client: RestApiClient, id: string): Promise<FormSummary | null> => {
  try {
    const { form } = (await client.get<{ data: { form: StoredForm | null } }>(`/rest/forms/${id}`)).data;

    return form && toSummary(form);
  } catch {
    return null;
  }
};

export const fetchForms = async (client: RestApiClient): Promise<FormSummary[]> => {
  const response = await client.get<FormsResponse>('/rest/forms', {
    query: { limit: 200, order_by: 'createdAt[DescNullsLast]' },
  });

  return response.data.forms.map(toSummary);
};
