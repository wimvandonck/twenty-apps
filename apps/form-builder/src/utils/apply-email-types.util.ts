import { type EmailTypeSummary } from 'src/types/email-type-summary';
import { type FormDefinition } from 'src/types/form-definition';

// An email type can be switched off or deleted after the form was saved, and
// the Consents app can be removed (null). Nobody can consent to it any more,
// so its box goes, and so does a list that requires it.
export const applyEmailTypes = (definition: FormDefinition, emailTypes: EmailTypeSummary[] | null): FormDefinition => {
  const exists = (emailTypeId: string) => (emailTypes ?? []).some(({ id }) => id === emailTypeId);

  return {
    ...definition,
    consents: definition.consents.filter(({ emailTypeId }) => exists(emailTypeId)),
    lists: definition.lists.filter(({ emailTypeId }) => emailTypeId === null || exists(emailTypeId)),
  };
};
