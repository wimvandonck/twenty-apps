type ListUpdate = {
  updatedFields?: string[];
  before?: { listId?: string | null };
  after?: { listId?: string | null };
};

// Whether an update of a segment moved it to another list.
export const hasListChanged = ({ updatedFields, before, after }: ListUpdate): boolean =>
  before?.listId !== undefined && after?.listId !== undefined
    ? before.listId !== after.listId
    : (updatedFields ?? []).includes('listId');
