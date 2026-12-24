import { type Reader } from 'src/twenty-client/create-patient-reader';
import { isMissing } from 'src/twenty-client/is-missing';
import { type RecordByIdLoader } from 'src/types/record-by-id-loader';

type OneResponse = { data: Record<string, ({ id: string } & Record<string, unknown>) | null> };

export const createRecordByIdLoader =
  (client: Reader): RecordByIdLoader =>
  async (objectNamePlural, id) => {
    try {
      return Object.values((await client.get<OneResponse>(`/rest/${objectNamePlural}/${id}`)).data)[0] ?? null;
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }

      return null;
    }
  };
