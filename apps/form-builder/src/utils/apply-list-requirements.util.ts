import { MAX_LISTS } from 'src/constants/list-objects';
import { type FormDefinition } from 'src/types/form-definition';
import { type ListSummary } from 'src/types/list-summary';

// A list can get, change or lose its required email type after the form was
// saved. The form follows the list as it is now, and leaves out one that was
// deleted. When the lists cannot be read, or not all of them, it keeps what was
// saved.
export const applyListRequirements = (definition: FormDefinition, lists: ListSummary[] | null): FormDefinition => ({
  ...definition,
  lists: definition.lists.flatMap((list) => {
    const current = lists?.find(({ id }) => id === list.listId);

    if (current === undefined) {
      return lists !== null && lists.length < MAX_LISTS ? [] : [list];
    }

    return [
      {
        ...list,
        emailTypeId: current.requiredEmailTypeId,
        // A list that requires consent always asks.
        optIn: list.optIn || current.requiredEmailTypeId !== null,
      },
    ];
  }),
});
