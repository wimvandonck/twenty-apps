import { type RestApiClient } from 'twenty-client-sdk/rest';

import { patiently, type Patience } from 'src/twenty-client/create-patient-record-api';

export type Reader = Pick<RestApiClient, 'get'>;

// Reads that wait when Twenty's limit on requests is reached.
export const createPatientReader = (client: Reader, patience: Patience): Reader => ({
  get: <T>(...args: Parameters<RestApiClient['get']>): Promise<T> => patiently(() => client.get<T>(...args), patience)(),
});
