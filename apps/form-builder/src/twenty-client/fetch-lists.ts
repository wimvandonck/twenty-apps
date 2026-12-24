import { LIST_OBJECT_NAME_PLURAL, MAX_LISTS } from 'src/constants/list-objects';
import { type Reader } from 'src/twenty-client/create-patient-reader';
import { isMissingObject } from 'src/twenty-client/is-missing';
import { type ListSummary } from 'src/types/list-summary';

type ListsResponse = {
  data: Record<string, Array<{ id: string; name: string | null; requiredEmailTypeId?: string | null }>>;
};

// The workspace's lists, or null when it has no lists at all (an older
// Twenty). Forms work without them.
export const fetchLists = async (client: Reader): Promise<ListSummary[] | null> => {
  try {
    const response = await client.get<ListsResponse>(`/rest/${LIST_OBJECT_NAME_PLURAL}`, {
      query: { limit: MAX_LISTS },
    });

    return (Object.values(response.data)[0] ?? [])
      .map(({ id, name, requiredEmailTypeId }) => ({ id, name: name ?? '', requiredEmailTypeId: requiredEmailTypeId ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    if (!isMissingObject(error)) {
      throw error;
    }

    return null;
  }
};
