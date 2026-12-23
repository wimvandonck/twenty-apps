import { EMPTY_FORM_DEFINITION } from 'src/constants/empty-form-definition';
import { type FormDefinition } from 'src/types/form-definition';
import { type ObjectMetadata } from 'src/types/object-metadata';
import { normalizeDefinition } from 'src/utils/normalize-definition.util';
import { parseFormDefinition } from 'src/utils/parse-form-definition.util';

// The definition the builder edits, and the snapshot it counts as saved. The
// snapshot is the stored definition, so what normalization changed on opening
// (a field that became required, say) can be saved.
export const openFormDefinition = (
  storedDefinition: unknown,
  formName: string,
  objects: ObjectMetadata[],
): { definition: FormDefinition; snapshot: string } => {
  const stored = parseFormDefinition(storedDefinition) ?? { ...EMPTY_FORM_DEFINITION, title: formName };

  return { definition: normalizeDefinition(stored, objects), snapshot: JSON.stringify(stored) };
};
