import { type FormDefinition } from 'src/types/form-definition';
import { type ListSummary } from 'src/types/list-summary';

// A list can get, change or lose its required email type after the form was
// saved. The form follows the list as it is now. A list that cannot be read
// keeps what was saved.
export const applyListRequirements = (definition: FormDefinition, lists: ListSummary[] | null): FormDefinition => ({
  ...definition,
  lists: definition.lists.map((list) => {
    const current = lists?.find(({ id }) => id === list.listId);

    return current === undefined
      ? list
      : {
          ...list,
          emailTypeId: current.requiredEmailTypeId,
          // A list that requires consent always asks.
          optIn: list.optIn || current.requiredEmailTypeId !== null,
        };
  }),
});
