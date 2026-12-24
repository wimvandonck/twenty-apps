import { type EmailTypeSummary } from 'src/types/email-type-summary';
import { type FormDefinition } from 'src/types/form-definition';
import { type ListSummary } from 'src/types/list-summary';
import { applyEmailTypes } from 'src/utils/apply-email-types.util';
import { applyListRequirements } from 'src/utils/apply-list-requirements.util';

// The form with its lists and consent boxes as they are now in Twenty. The
// page and a submission both use it, so they ask the same.
export const loadCurrentDefinition = async (
  definition: FormDefinition,
  loaders: { lists: () => Promise<ListSummary[] | null>; emailTypes: () => Promise<EmailTypeSummary[] | null> },
): Promise<FormDefinition> => {
  const followed = applyListRequirements(definition, definition.lists.length > 0 ? await loaders.lists() : null);
  const asksConsent = followed.consents.length > 0 || followed.lists.some(({ emailTypeId }) => emailTypeId !== null);

  return asksConsent ? applyEmailTypes(followed, await loaders.emailTypes()) : followed;
};
