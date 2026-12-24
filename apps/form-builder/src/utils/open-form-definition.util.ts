import { EMPTY_FORM_DEFINITION } from 'src/constants/empty-form-definition';
import { type FormDefinition } from 'src/types/form-definition';
import { type ListSummary } from 'src/types/list-summary';
import { type ObjectMetadata } from 'src/types/object-metadata';
import { applyListRequirements } from 'src/utils/apply-list-requirements.util';
import { normalizeDefinition } from 'src/utils/normalize-definition.util';
import { parseFormDefinition } from 'src/utils/parse-form-definition.util';

// Key order differs between the parser and normalization, so equality is
// judged on sorted keys.
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  );

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

// The definition the builder edits, and the snapshot it counts as saved. The
// snapshot is the stored definition, so what normalization changed on opening
// (a field that became required, say) can be saved.
export const openFormDefinition = (
  storedDefinition: unknown,
  formName: string,
  objects: ObjectMetadata[],
  lists: ListSummary[] | null = null,
): { definition: FormDefinition; snapshot: string; isUnreadable: boolean } => {
  const parsed = parseFormDefinition(storedDefinition, { allowEmpty: true });
  const stored = parsed ?? { ...EMPTY_FORM_DEFINITION, title: formName };

  const definition = normalizeDefinition(applyListRequirements(stored, lists), objects);
  const isUnchanged = canonical(stored) === canonical(definition);

  return {
    definition,
    snapshot: JSON.stringify(isUnchanged ? definition : stored),
    // Something is stored that the builder cannot show; saving would replace it.
    isUnreadable: parsed === null && isObject(storedDefinition) && Object.keys(storedDefinition).length > 0,
  };
};
